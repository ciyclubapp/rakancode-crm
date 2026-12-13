package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"math/rand/v2"
	"strings"
	"sync"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	waLog "go.mau.fi/whatsmeow/util/log"
	"google.golang.org/protobuf/proto"
)

// LinkView is what the CRM sees of one number.
type LinkView struct {
	AccountID string    `json:"account_id"`
	Phone     string    `json:"phone"`
	State     string    `json:"state"` // pairing, connected, disconnected, logged_out, banned, wrong_number, error, unlinked
	JID       string    `json:"jid,omitempty"`
	QR        string    `json:"qr,omitempty"`        // current QR text while pairing by QR (changes about every 20 s)
	PairCode  string    `json:"pair_code,omitempty"` // 8-character code while pairing by code
	Detail    string    `json:"detail,omitempty"`
	Since     time.Time `json:"since"`
}

// Gateway is what the HTTP API needs (the manager; a fake in tests).
type Gateway interface {
	Link(ctx context.Context, accountID, phone, method string) (LinkView, error)
	View(accountID string) (LinkView, bool)
	All() []LinkView
	Unlink(ctx context.Context, accountID string) error
	Send(ctx context.Context, accountID, to, text string) (string, error)
}

var (
	ErrNeverLink   = errors.New("this number must never be linked by QR")
	ErrBusy        = errors.New("this number is already linked; unlink it first")
	ErrNotLinked   = errors.New("this number is not linked")
	ErrNotReady    = errors.New("this number is not connected right now; the message was not sent")
	ErrBadNumber   = errors.New("give the number with its country code, digits only")
	ErrUnknownLink = errors.New("unknown number")
)

type link struct {
	mu       sync.Mutex
	view     LinkView
	cli      *whatsmeow.Client
	cancel   context.CancelFunc // stops a pairing in progress
	lastSend time.Time
	sendMu   sync.Mutex
}

type Manager struct {
	db        *sql.DB
	cfg       Config
	out       *Outbox
	container *sqlstore.Container
	waLog     waLog.Logger

	mu    sync.Mutex
	links map[string]*link
}

func NewManager(ctx context.Context, db *sql.DB, cfg Config, out *Outbox) (*Manager, error) {
	store.SetOSInfo("Rakancode CRM", [3]uint32{1, 0, 0})
	wl := waLog.Stdout("wa", "WARN", false)
	c := sqlstore.NewWithDB(db, "postgres", wl)
	if err := c.Upgrade(ctx); err != nil {
		return nil, err
	}
	return &Manager{db: db, cfg: cfg, out: out, container: c, waLog: wl, links: map[string]*link{}}, nil
}

// Start reconnects every number that was linked before (no scan needed).
func (m *Manager) Start(ctx context.Context) {
	rows, err := m.db.QueryContext(ctx, "SELECT account_id, phone, coalesce(jid, '') FROM rc_links")
	if err != nil {
		log.Print("gateway: could not read links: ", err)
		return
	}
	type row struct{ id, phone, jid string }
	var all []row
	for rows.Next() {
		var r row
		if rows.Scan(&r.id, &r.phone, &r.jid) == nil {
			all = append(all, r)
		}
	}
	rows.Close()
	for _, r := range all {
		l := &link{view: LinkView{AccountID: r.id, Phone: r.phone, State: "unlinked", Since: time.Now().UTC()}}
		m.mu.Lock()
		m.links[r.id] = l
		m.mu.Unlock()
		if r.jid == "" {
			continue // a pairing that never finished
		}
		jid, err := types.ParseJID(r.jid)
		if err != nil {
			continue
		}
		dev, err := m.container.GetDevice(ctx, jid)
		if err != nil || dev == nil {
			m.setState(ctx, l, "logged_out", "", "WhatsApp keys are gone: link the number again")
			_, _ = m.db.ExecContext(ctx, "UPDATE rc_links SET jid = NULL, updated_at = now() WHERE account_id = $1", r.id)
			continue
		}
		l.cli = m.newClient(dev, l)
		l.view.JID = r.jid
		if err := l.cli.Connect(); err != nil {
			m.setState(ctx, l, "disconnected", r.jid, err.Error())
		}
	}
	log.Printf("gateway: %d numbers known", len(all))
}

func (m *Manager) Close() {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, l := range m.links {
		if l.cli != nil {
			l.cli.Disconnect()
		}
	}
}

func (m *Manager) newClient(dev *store.Device, l *link) *whatsmeow.Client {
	cli := whatsmeow.NewClient(dev, m.waLog)
	cli.EnableAutoReconnect = true
	cli.AddEventHandler(func(evt any) { m.handle(l, evt) })
	return cli
}

func (m *Manager) get(accountID string) *link {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.links[accountID]
}

func (m *Manager) View(accountID string) (LinkView, bool) {
	l := m.get(accountID)
	if l == nil {
		return LinkView{}, false
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.view, true
}

func (m *Manager) All() []LinkView {
	m.mu.Lock()
	ls := make([]*link, 0, len(m.links))
	for _, l := range m.links {
		ls = append(ls, l)
	}
	m.mu.Unlock()
	out := make([]LinkView, 0, len(ls))
	for _, l := range ls {
		l.mu.Lock()
		v := l.view
		l.mu.Unlock()
		v.QR, v.PairCode = "", "" // only shown for one number at a time
		out = append(out, v)
	}
	return out
}

// setState records a state change and tells the CRM (only when it changed).
func (m *Manager) setState(ctx context.Context, l *link, state, jid, detail string) {
	l.mu.Lock()
	changed := l.view.State != state || (jid != "" && l.view.JID != jid)
	l.view.State, l.view.Detail = state, detail
	if jid != "" {
		l.view.JID = jid
	}
	if state != "pairing" {
		l.view.QR, l.view.PairCode = "", ""
	}
	if changed {
		l.view.Since = time.Now().UTC()
	}
	id, j := l.view.AccountID, l.view.JID
	l.mu.Unlock()
	if changed {
		m.out.Add(ctx, Event{Kind: "connection", AccountID: id, State: state, JID: j, Detail: detail})
	}
}

// Link starts linking a number: method "qr" (scan) or "code" (8-character code typed on the phone).
func (m *Manager) Link(ctx context.Context, accountID, phone, method string) (LinkView, error) {
	phone = digits(phone)
	if len(phone) < 8 || len(phone) > 15 {
		return LinkView{}, ErrBadNumber
	}
	if m.cfg.NeverLink[phone] {
		return LinkView{}, ErrNeverLink
	}
	m.mu.Lock()
	l := m.links[accountID]
	if l == nil {
		l = &link{view: LinkView{AccountID: accountID}}
		m.links[accountID] = l
	}
	m.mu.Unlock()

	l.mu.Lock()
	if l.cli != nil && l.cli.Store.ID != nil && (l.view.State == "connected" || l.view.State == "disconnected") {
		l.mu.Unlock()
		return LinkView{}, ErrBusy
	}
	if l.cancel != nil {
		l.cancel()
	}
	if l.cli != nil {
		l.cli.Disconnect()
	}
	l.view = LinkView{AccountID: accountID, Phone: phone, State: "pairing", Since: time.Now().UTC()}
	pctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	l.cancel = cancel
	dev := m.container.NewDevice()
	l.cli = m.newClient(dev, l)
	cli := l.cli
	l.mu.Unlock()

	if _, err := m.db.ExecContext(ctx, `INSERT INTO rc_links (account_id, phone, jid) VALUES ($1, $2, NULL)
	  ON CONFLICT (account_id) DO UPDATE SET phone = $2, jid = NULL, updated_at = now()`, accountID, phone); err != nil {
		cancel()
		return LinkView{}, err
	}
	m.out.Add(ctx, Event{Kind: "connection", AccountID: accountID, State: "pairing"})

	qr, err := cli.GetQRChannel(pctx)
	if err != nil {
		cancel()
		return LinkView{}, err
	}
	if err := cli.Connect(); err != nil {
		cancel()
		return LinkView{}, err
	}
	first := make(chan struct{})
	go func() {
		once := sync.Once{}
		for item := range qr {
			switch item.Event {
			case "code":
				l.mu.Lock()
				if method == "qr" {
					l.view.QR = item.Code
				}
				l.mu.Unlock()
				once.Do(func() { close(first) })
			case "success":
				// PairSuccess / Connected events carry the rest.
			default:
				detail := item.Event
				if item.Error != nil {
					detail = item.Error.Error()
				}
				m.setState(context.Background(), l, "error", "", "linking did not finish ("+detail+"): try again")
				once.Do(func() { close(first) })
				return
			}
		}
	}()
	select {
	case <-first:
	case <-time.After(20 * time.Second):
	}
	if method == "code" {
		code, err := cli.PairPhone(pctx, phone, true, whatsmeow.PairClientChrome, "Chrome (Linux)")
		if err != nil {
			return LinkView{}, fmt.Errorf("could not get a pairing code: %w", err)
		}
		l.mu.Lock()
		l.view.PairCode = code
		l.mu.Unlock()
	}
	v, _ := m.View(accountID)
	return v, nil
}

// Unlink logs the device out on WhatsApp's side and forgets it.
func (m *Manager) Unlink(ctx context.Context, accountID string) error {
	l := m.get(accountID)
	if l == nil {
		return ErrUnknownLink
	}
	l.mu.Lock()
	cli := l.cli
	if l.cancel != nil {
		l.cancel()
	}
	l.mu.Unlock()
	if cli != nil {
		if cli.Store.ID != nil {
			lctx, cancel := context.WithTimeout(ctx, 20*time.Second)
			if err := cli.Logout(lctx); err != nil {
				log.Printf("gateway: logout %s: %v (removing locally)", accountID, err)
				_ = m.container.DeleteDevice(ctx, cli.Store)
			}
			cancel()
		}
		cli.Disconnect()
	}
	if _, err := m.db.ExecContext(ctx, "DELETE FROM rc_links WHERE account_id = $1", accountID); err != nil {
		return err
	}
	m.mu.Lock()
	delete(m.links, accountID)
	m.mu.Unlock()
	m.out.Add(ctx, Event{Kind: "connection", AccountID: accountID, State: "unlinked"})
	return nil
}

// Send sends a text message, human-paced: at least 2–3.5 s between messages on one number.
func (m *Manager) Send(ctx context.Context, accountID, to, text string) (string, error) {
	l := m.get(accountID)
	if l == nil {
		return "", ErrUnknownLink
	}
	to = digits(to)
	if len(to) < 8 || len(to) > 15 {
		return "", ErrBadNumber
	}
	l.sendMu.Lock()
	defer l.sendMu.Unlock()
	l.mu.Lock()
	cli, state := l.cli, l.view.State
	wait := time.Until(l.lastSend.Add(2*time.Second + time.Duration(rand.IntN(1500))*time.Millisecond))
	l.mu.Unlock()
	if cli == nil || cli.Store.ID == nil {
		return "", ErrNotLinked
	}
	if state != "connected" || !cli.IsConnected() {
		return "", ErrNotReady
	}
	if wait > 0 {
		select {
		case <-time.After(wait):
		case <-ctx.Done():
			return "", ctx.Err()
		}
	}
	jid := types.NewJID(to, types.DefaultUserServer)
	resp, err := cli.SendMessage(ctx, jid, &waE2E.Message{Conversation: proto.String(text)})
	l.mu.Lock()
	l.lastSend = time.Now()
	l.mu.Unlock()
	if err != nil {
		return "", err
	}
	return resp.ID, nil
}

// handle turns WhatsApp events into CRM events.
func (m *Manager) handle(l *link, evt any) {
	ctx := context.Background()
	l.mu.Lock()
	id, expected, cli := l.view.AccountID, l.view.Phone, l.cli
	l.mu.Unlock()
	switch v := evt.(type) {
	case *events.PairSuccess:
		got := v.ID.User
		if got != expected || m.cfg.NeverLink[got] {
			reason := fmt.Sprintf("the phone that scanned is +%s, not +%s: unlinked again", got, expected)
			if m.cfg.NeverLink[got] {
				reason = fmt.Sprintf("+%s must never be linked by QR: unlinked again", got)
			}
			go func() {
				lctx, cancel := context.WithTimeout(ctx, 20*time.Second)
				defer cancel()
				if cli != nil {
					_ = cli.Logout(lctx)
					cli.Disconnect()
				}
				_, _ = m.db.ExecContext(lctx, "UPDATE rc_links SET jid = NULL, updated_at = now() WHERE account_id = $1", id)
			}()
			m.setState(ctx, l, "wrong_number", "", reason)
			return
		}
		jid := v.ID.ToNonAD().String()
		if _, err := m.db.ExecContext(ctx, "UPDATE rc_links SET jid = $2, updated_at = now() WHERE account_id = $1", id, v.ID.String()); err != nil {
			log.Printf("gateway: could not save link for %s: %v", id, err)
		}
		m.setState(ctx, l, "linked", jid, "")
	case *events.Connected:
		m.setState(ctx, l, "connected", "", "")
		if cli != nil && cli.Store.PushName != "" {
			_ = cli.SendPresence(ctx, types.PresenceAvailable)
		}
	case *events.Disconnected:
		l.mu.Lock()
		pairing := l.view.State == "pairing" || l.view.State == "wrong_number"
		l.mu.Unlock()
		if !pairing {
			m.setState(ctx, l, "disconnected", "", "reconnecting")
		}
	case *events.LoggedOut:
		_, _ = m.db.ExecContext(ctx, "UPDATE rc_links SET jid = NULL, updated_at = now() WHERE account_id = $1", id)
		m.setState(ctx, l, "logged_out", "", "the phone unlinked this device (reason "+v.Reason.String()+"): link it again")
	case *events.TemporaryBan:
		m.setState(ctx, l, "banned", "", v.String())
	case *events.StreamReplaced:
		m.setState(ctx, l, "error", "", "another session took over this number")
	case *events.ClientOutdated:
		m.setState(ctx, l, "error", "", "WhatsApp says this gateway is out of date: update whatsmeow")
	case *events.ConnectFailure:
		m.setState(ctx, l, "error", "", fmt.Sprintf("connect failed: %v %s", v.Reason, v.Message))
	case *events.Message:
		m.onMessage(ctx, l, cli, v)
	case *events.Receipt:
		if v.IsGroup || len(v.MessageIDs) == 0 {
			return
		}
		status := ""
		switch v.Type {
		case types.ReceiptTypeDelivered:
			status = "delivered"
		case types.ReceiptTypeRead, types.ReceiptTypePlayed:
			status = "read"
		}
		if status == "" {
			return
		}
		ids := make([]string, len(v.MessageIDs))
		copy(ids, v.MessageIDs)
		m.out.Add(ctx, Event{Kind: "receipt", AccountID: id, MessageIDs: ids, Status: status, At: v.Timestamp.UTC()})
	}
}

func (m *Manager) onMessage(ctx context.Context, l *link, cli *whatsmeow.Client, v *events.Message) {
	info := v.Info
	chat := info.Chat
	if info.IsGroup || chat.Server == types.BroadcastServer || chat.Server == types.NewsletterServer || chat.IsBroadcastList() {
		return
	}
	typ, text := content(v.Message)
	if typ == "" {
		return
	}
	// The contact is the other side of the chat. For chats addressed by hidden id (LID), find the number.
	phone, lid := "", ""
	switch chat.Server {
	case types.DefaultUserServer:
		phone = chat.User
	case types.HiddenUserServer:
		lid = chat.User
		alt := info.SenderAlt
		if info.IsFromMe {
			alt = info.RecipientAlt
		}
		if alt.Server == types.DefaultUserServer {
			phone = alt.User
		} else if cli != nil {
			if pn, err := cli.Store.LIDs.GetPNForLID(ctx, chat); err == nil && !pn.IsEmpty() {
				phone = pn.User
			}
		}
	default:
		return
	}
	dir, name := "in", info.PushName
	if info.IsFromMe {
		dir, name = "out", ""
	}
	l.mu.Lock()
	id := l.view.AccountID
	l.mu.Unlock()
	m.out.Add(ctx, Event{
		Kind: "message", AccountID: id, MessageID: info.ID, Direction: dir, Phone: phone, LID: lid,
		PushName: name, Type: typ, Text: text, At: info.Timestamp.UTC(),
	})
}

// content returns the message type and its text (caption, file name…); "" for messages that are not
// shown in a chat (reactions, edits, protocol messages).
func content(m *waE2E.Message) (string, string) {
	if m == nil {
		return "", ""
	}
	switch {
	case m.GetConversation() != "":
		return "text", m.GetConversation()
	case m.GetExtendedTextMessage() != nil:
		return "text", m.GetExtendedTextMessage().GetText()
	case m.GetImageMessage() != nil:
		return "image", m.GetImageMessage().GetCaption()
	case m.GetVideoMessage() != nil:
		return "video", m.GetVideoMessage().GetCaption()
	case m.GetAudioMessage() != nil:
		return "audio", ""
	case m.GetDocumentMessage() != nil:
		return "document", strings.TrimSpace(m.GetDocumentMessage().GetFileName() + " " + m.GetDocumentMessage().GetCaption())
	case m.GetStickerMessage() != nil:
		return "sticker", ""
	case m.GetLocationMessage() != nil:
		return "location", m.GetLocationMessage().GetName()
	case m.GetContactMessage() != nil:
		return "contact", m.GetContactMessage().GetDisplayName()
	case m.GetButtonsResponseMessage() != nil:
		return "text", m.GetButtonsResponseMessage().GetSelectedDisplayText()
	case m.GetListResponseMessage() != nil:
		return "text", m.GetListResponseMessage().GetTitle()
	case m.GetTemplateButtonReplyMessage() != nil:
		return "text", m.GetTemplateButtonReplyMessage().GetSelectedDisplayText()
	case m.GetEphemeralMessage() != nil:
		return content(m.GetEphemeralMessage().GetMessage())
	case m.GetViewOnceMessage() != nil:
		return content(m.GetViewOnceMessage().GetMessage())
	case m.GetProtocolMessage() != nil, m.GetReactionMessage() != nil, m.GetSenderKeyDistributionMessage() != nil:
		return "", ""
	}
	return "other", ""
}
