package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"time"
)

// Event is one thing the CRM should know about. Kind: message, receipt, connection.
type Event struct {
	Kind      string    `json:"kind"`
	AccountID string    `json:"account_id"`
	At        time.Time `json:"at"`

	// message
	MessageID string `json:"message_id,omitempty"`
	Direction string `json:"direction,omitempty"` // in | out (out = typed on the phone itself)
	Phone     string `json:"phone,omitempty"`     // the contact's number, digits, when known
	LID       string `json:"lid,omitempty"`       // the contact's hidden WhatsApp id, when no number is known
	PushName  string `json:"push_name,omitempty"`
	Type      string `json:"type,omitempty"`
	Text      string `json:"text,omitempty"`

	// receipt
	MessageIDs []string `json:"message_ids,omitempty"`
	Status     string   `json:"status,omitempty"` // delivered | read

	// connection
	State  string `json:"state,omitempty"` // pairing, linked, connected, disconnected, logged_out, banned, wrong_number, error
	JID    string `json:"jid,omitempty"`
	Detail string `json:"detail,omitempty"`
}

// Outbox keeps events in Postgres until the CRM has accepted them, in order.
type Outbox struct {
	db     *sql.DB
	url    string
	secret string
	client *http.Client
	wake   chan struct{}
}

func NewOutbox(db *sql.DB, url, secret string) *Outbox {
	return &Outbox{db: db, url: url, secret: secret, client: &http.Client{Timeout: 60 * time.Second}, wake: make(chan struct{}, 1)}
}

// Add stores an event and wakes the sender.
func (o *Outbox) Add(ctx context.Context, e Event) {
	if e.At.IsZero() {
		e.At = time.Now().UTC()
	}
	b, _ := json.Marshal(e)
	if _, err := o.db.ExecContext(ctx, "INSERT INTO rc_outbox (body) VALUES ($1)", string(b)); err != nil {
		log.Printf("gateway: outbox: could not store %s event: %v", e.Kind, err)
		return
	}
	select {
	case o.wake <- struct{}{}:
	default:
	}
}

// Sign returns the signature header value for a body: "sha256=" + hex HMAC-SHA256.
func Sign(secret string, body []byte) string {
	m := hmac.New(sha256.New, []byte(secret))
	m.Write(body)
	return "sha256=" + hex.EncodeToString(m.Sum(nil))
}

// Run posts waiting events in batches, oldest first, until ctx ends. It touches the database only when
// there is something to send (a new event, or a retry after a failure), so an idle Neon database can
// suspend instead of running all day.
func (o *Outbox) Run(ctx context.Context) {
	retry := true // check once at start for events left from before a restart
	for {
		if retry {
			for o.flush(ctx) {
			}
			retry = o.pending(ctx)
		}
		var later <-chan time.Time
		if retry {
			later = time.After(10 * time.Second)
		}
		select {
		case <-ctx.Done():
			return
		case <-o.wake:
			retry = true
		case <-later:
		}
	}
}

// maxAttempts: tries before an event is given up (with 5-minute gaps at most, about 2 hours).
const maxAttempts = 30

// pending reports whether events are still waiting (e.g. the CRM was unreachable).
func (o *Outbox) pending(ctx context.Context) bool {
	var n int
	if err := o.db.QueryRowContext(ctx, "SELECT count(*) FROM rc_outbox").Scan(&n); err != nil {
		return true
	}
	return n > 0
}

// flush sends one batch; true when it sent a full batch and more may be waiting.
func (o *Outbox) flush(ctx context.Context) bool {
	rows, err := o.db.QueryContext(ctx, "SELECT id, body FROM rc_outbox WHERE next_at <= now() ORDER BY id LIMIT 20")
	if err != nil {
		return false
	}
	var ids []int64
	var events []json.RawMessage
	for rows.Next() {
		var id int64
		var body []byte
		if rows.Scan(&id, &body) == nil {
			ids = append(ids, id)
			events = append(events, body)
		}
	}
	rows.Close()
	if len(ids) == 0 {
		return false
	}
	if err := o.post(ctx, events); err != nil {
		log.Printf("gateway: outbox: %d events not delivered yet: %v", len(ids), err)
		_, _ = o.db.ExecContext(ctx, `UPDATE rc_outbox SET attempts = attempts + 1, last_error = $2,
		  next_at = now() + make_interval(secs => least(300, power(2, attempts + 1)))
		  WHERE id = ANY($1)`, int64Array(ids), err.Error())
		// An event the CRM keeps refusing must not be retried for ever (about 2 hours of tries): drop it.
		var dropped int
		_ = o.db.QueryRowContext(ctx, `WITH d AS (DELETE FROM rc_outbox WHERE id = ANY($1) AND attempts >= $2 RETURNING 1) SELECT count(*) FROM d`,
			int64Array(ids), maxAttempts).Scan(&dropped)
		if dropped > 0 {
			log.Printf("gateway: outbox: dropped %d events after %d tries", dropped, maxAttempts)
		}
		return false
	}
	_, _ = o.db.ExecContext(ctx, "DELETE FROM rc_outbox WHERE id = ANY($1)", int64Array(ids))
	return len(ids) == 20
}

func (o *Outbox) post(ctx context.Context, events []json.RawMessage) error {
	body, _ := json.Marshal(map[string]any{"events": events})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, o.url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("content-type", "application/json")
	req.Header.Set("x-rakancode-signature", Sign(o.secret, body))
	res, err := o.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		msg, _ := io.ReadAll(io.LimitReader(res.Body, 300))
		return fmt.Errorf("CRM answered %d %s", res.StatusCode, msg)
	}
	return nil
}

// int64Array formats ids as a Postgres array literal (lib/pq takes it as text).
func int64Array(ids []int64) string {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, id := range ids {
		if i > 0 {
			b.WriteByte(',')
		}
		fmt.Fprint(&b, id)
	}
	b.WriteByte('}')
	return b.String()
}
