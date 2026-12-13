package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"google.golang.org/protobuf/proto"
)

const testSecret = "test-secret-0123456789-0123456789-abcdef"
const acct = "4d396139-7154-45a8-aab0-e1dacd2eb38c"

type fakeGW struct {
	mu   sync.Mutex
	sent []string
}

func (f *fakeGW) Link(_ context.Context, id, phone, method string) (LinkView, error) {
	if digits(phone) == "601156652055" {
		return LinkView{}, ErrNeverLink
	}
	v := LinkView{AccountID: id, Phone: digits(phone), State: "pairing"}
	if method == "qr" {
		v.QR = "2@abc"
	} else {
		v.PairCode = "ABCD1234"
	}
	return v, nil
}
func (f *fakeGW) View(id string) (LinkView, bool) {
	return LinkView{AccountID: id, State: "connected"}, id == acct
}
func (f *fakeGW) All() []LinkView                       { return []LinkView{{AccountID: acct, State: "connected"}} }
func (f *fakeGW) Unlink(context.Context, string) error { return nil }
func (f *fakeGW) Send(_ context.Context, id, to, text string) (string, error) {
	if to == "60100000000" {
		return "", ErrNotReady
	}
	f.mu.Lock()
	f.sent = append(f.sent, to+":"+text)
	f.mu.Unlock()
	return "3EB0ABC", nil
}

func call(t *testing.T, h http.Handler, method, path, key, body string) (int, map[string]any) {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if key != "" {
		req.Header.Set("x-gateway-key", key)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

func TestAPI(t *testing.T) {
	g := &fakeGW{}
	h := NewAPI(g, testSecret)
	if c, _ := call(t, h, "GET", "/ping", "", ""); c != 200 {
		t.Fatalf("ping %d", c)
	}
	if c, _ := call(t, h, "GET", "/links", "", ""); c != 401 {
		t.Fatalf("no key should be refused, got %d", c)
	}
	if c, _ := call(t, h, "GET", "/links", "wrong", ""); c != 401 {
		t.Fatalf("wrong key should be refused, got %d", c)
	}
	if c, _ := call(t, h, "GET", "/links/not-an-id", testSecret, ""); c != 400 {
		t.Fatalf("bad id should be 400, got %d", c)
	}
	if c, out := call(t, h, "POST", "/links/"+acct+"/link", testSecret, `{"phone":"+60 10-810 6870","method":"qr"}`); c != 200 || out["qr"] != "2@abc" || out["phone"] != "60108106870" {
		t.Fatalf("link qr: %d %v", c, out)
	}
	if c, out := call(t, h, "POST", "/links/"+acct+"/link", testSecret, `{"phone":"60108106870","method":"code"}`); c != 200 || out["pair_code"] != "ABCD1234" {
		t.Fatalf("link code: %d %v", c, out)
	}
	if c, _ := call(t, h, "POST", "/links/"+acct+"/link", testSecret, `{"phone":"60108106870","method":"sms"}`); c != 400 {
		t.Fatalf("bad method: %d", c)
	}
	if c, out := call(t, h, "POST", "/links/"+acct+"/link", testSecret, `{"phone":"+60 11-5665 2055","method":"qr"}`); c != 400 || !strings.Contains(out["error"].(string), "never") {
		t.Fatalf("never-link number: %d %v", c, out)
	}
	if c, out := call(t, h, "POST", "/links/"+acct+"/send", testSecret, `{"to":"60123456789","text":"  Hello  "}`); c != 200 || out["message_id"] != "3EB0ABC" {
		t.Fatalf("send: %d %v", c, out)
	}
	if g.sent[0] != "60123456789:Hello" {
		t.Fatalf("text not trimmed: %v", g.sent)
	}
	if c, _ := call(t, h, "POST", "/links/"+acct+"/send", testSecret, `{"to":"60100000000","text":"x"}`); c != 409 {
		t.Fatalf("not connected should be 409, got %d", c)
	}
	if c, _ := call(t, h, "POST", "/links/"+acct+"/send", testSecret, `{"to":"60123456789","text":""}`); c != 400 {
		t.Fatalf("empty text should be 400, got %d", c)
	}
	if c, _ := call(t, h, "GET", "/links/9d396139-7154-45a8-aab0-e1dacd2eb38c", testSecret, ""); c != 404 {
		t.Fatalf("unknown link should be 404, got %d", c)
	}
}

func TestContent(t *testing.T) {
	cases := []struct {
		m        *waE2E.Message
		typ, txt string
	}{
		{&waE2E.Message{Conversation: proto.String("hi")}, "text", "hi"},
		{&waE2E.Message{ExtendedTextMessage: &waE2E.ExtendedTextMessage{Text: proto.String("link https://x")}}, "text", "link https://x"},
		{&waE2E.Message{ImageMessage: &waE2E.ImageMessage{Caption: proto.String("poster")}}, "image", "poster"},
		{&waE2E.Message{ReactionMessage: &waE2E.ReactionMessage{Text: proto.String("👍")}}, "", ""},
		{&waE2E.Message{EphemeralMessage: &waE2E.FutureProofMessage{Message: &waE2E.Message{Conversation: proto.String("x")}}}, "text", "x"},
		{nil, "", ""},
	}
	for i, c := range cases {
		if typ, txt := content(c.m); typ != c.typ || txt != c.txt {
			t.Errorf("case %d: got %q %q", i, typ, txt)
		}
	}
}

func TestSign(t *testing.T) {
	// Same answer as Node: crypto.createHmac("sha256","k").update("{}").digest("hex")
	if got, want := Sign("k", []byte("{}")), "sha256="+nodeHMAC; got != want {
		t.Fatal(got)
	}
}

// Database tests: TEST_DATABASE_URL points at a Postgres where a scratch schema may be created.
func testDB(t *testing.T) *sql.DB {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	db, err := sql.Open("postgres", url)
	if err != nil {
		t.Fatal(err)
	}
	schema := "gw_test_" + strings.ReplaceAll(time.Now().Format("150405.000000"), ".", "")
	if _, err := db.Exec("CREATE SCHEMA " + schema); err != nil {
		t.Fatal(err)
	}
	db.Close()
	sep := "?"
	if strings.Contains(url, "?") {
		sep = "&"
	}
	db, err = sql.Open("postgres", url+sep+"search_path="+schema)
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1) // keeps search_path on one connection
	t.Cleanup(func() { db.Exec("DROP SCHEMA " + schema + " CASCADE"); db.Close() })
	return db
}

func TestOutboxDeliversSignedInOrderAndRetries(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	if err := migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	var mu sync.Mutex
	var got []string
	fails := 1
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if r.Header.Get("x-rakancode-signature") != Sign(testSecret, body) {
			w.WriteHeader(401)
			return
		}
		mu.Lock()
		defer mu.Unlock()
		if fails > 0 {
			fails--
			w.WriteHeader(503)
			return
		}
		var in struct{ Events []Event }
		_ = json.NewDecoder(bytes.NewReader(body)).Decode(&in)
		for _, e := range in.Events {
			got = append(got, e.MessageID)
		}
	}))
	defer srv.Close()
	o := NewOutbox(db, srv.URL, testSecret)
	for _, id := range []string{"A", "B", "C"} {
		o.Add(ctx, Event{Kind: "message", AccountID: acct, MessageID: id})
	}
	if o.flush(ctx) {
		t.Fatal("first flush should fail and stop")
	}
	_, _ = db.Exec("UPDATE rc_outbox SET next_at = now()") // skip the wait
	o.flush(ctx)
	mu.Lock()
	defer mu.Unlock()
	if strings.Join(got, "") != "ABC" {
		t.Fatalf("delivered %v", got)
	}
	var left int
	_ = db.QueryRow("SELECT count(*) FROM rc_outbox").Scan(&left)
	if left != 0 {
		t.Fatalf("%d events left", left)
	}
}

func TestManagerStartsOnPostgres(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	if err := migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	m, err := NewManager(ctx, db, Config{NeverLink: map[string]bool{"601156652055": true}}, NewOutbox(db, "http://127.0.0.1:1", testSecret))
	if err != nil {
		t.Fatal("whatsmeow store on Postgres: ", err)
	}
	// A number whose keys are gone is reported as logged out, not crashed on.
	_, _ = db.Exec("INSERT INTO rc_links (account_id, phone, jid) VALUES ($1, '60108106870', '60108106870:12@s.whatsapp.net')", acct)
	m.Start(ctx)
	v, ok := m.View(acct)
	if !ok || v.State != "logged_out" {
		t.Fatalf("got %+v", v)
	}
	if _, err := m.Link(ctx, acct, "+60 11-5665 2055", "qr"); err != ErrNeverLink {
		t.Fatalf("never-link: %v", err)
	}
}
const nodeHMAC = "add853b103fbcc936a194f9eb15e29c4ff08af6e47d5d1bca4f20218e31e4fff"

func TestCleanDSN(t *testing.T) {
	want := "postgresql://u:p@ep-x.neon.tech/db?sslmode=require"
	for _, in := range []string{want, " " + want + "\n", "psql '" + want + "'", `"` + want + `"`} {
		if got := cleanDSN(in); got != want {
			t.Errorf("%q → %q", in, got)
		}
	}
	if dsnHost(want) != "ep-x.neon.tech" || dsnHost("host=localhost") != "" {
		t.Error("dsnHost")
	}
}

func TestDsnShapeHidesSecrets(t *testing.T) {
	got := dsnShape("psqlx 'postgresql://rakancode_gateway:S3cret@pw@host/db'")
	if strings.Contains(got, "S3cret") || strings.Contains(got, "host") && strings.Contains(got, "host/db") || !strings.Contains(got, "2 @ signs") || !strings.Contains(got, "extra characters") {
		t.Fatal(got)
	}
}

func TestPasswordWithSymbols(t *testing.T) {
	raw := "postgresql://rakancode_gateway:a#b?c/d%e@f@ep-x.neon.tech/rakancode_crm?sslmode=require"
	got := cleanDSN(raw)
	u, err := url.Parse(got)
	if err != nil || u.Hostname() != "ep-x.neon.tech" || u.Path != "/rakancode_crm" || u.Query().Get("sslmode") != "require" {
		t.Fatalf("%v %q", err, got)
	}
	if pw, _ := u.User.Password(); pw != "a#b?c/d%e@f" || u.User.Username() != "rakancode_gateway" {
		t.Fatalf("password not kept: %q", pw)
	}
}
