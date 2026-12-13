// Rakancode WhatsApp gateway: keeps WhatsApp numbers linked by QR (as linked devices, like WhatsApp
// Web) connected around the clock, and passes messages between them and Rakancode CRM.
//
// It runs in a Cloudflare Container started by the CRM's Worker (decision 0009). WhatsApp login keys are
// kept in Postgres (Neon), in the schema the gateway's own database role defaults to, so a restart
// reconnects without a new scan. Everything it learns (messages, receipts, connection changes) is
// written to an outbox table first and then posted to the CRM, signed, so nothing is lost if the CRM
// is briefly unreachable.
//
// Settings (environment):
//
//	GATEWAY_DATABASE_URL  Postgres connection string for the gateway's role (secret)
//	GATEWAY_SECRET        shared secret: signs callbacks and guards this API (secret)
//	CALLBACK_URL          where events go, e.g. https://crm.rakancode.com/api/gateway/events
//	NEVER_LINK            numbers that must never be linked by QR, digits, comma-separated
//	PORT                  default 8080
package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	_ "github.com/lib/pq"
)

type Config struct {
	DatabaseURL string
	Secret      string
	CallbackURL string
	NeverLink   map[string]bool
	Port        string
}

func loadConfig() (Config, error) {
	c := Config{
		DatabaseURL: cleanDSN(os.Getenv("GATEWAY_DATABASE_URL")),
		Secret:      os.Getenv("GATEWAY_SECRET"),
		CallbackURL: os.Getenv("CALLBACK_URL"),
		NeverLink:   map[string]bool{},
		Port:        os.Getenv("PORT"),
	}
	if c.Port == "" {
		c.Port = "8080"
	}
	for _, n := range strings.Split(os.Getenv("NEVER_LINK"), ",") {
		if d := digits(n); d != "" {
			c.NeverLink[d] = true
		}
	}
	switch {
	case c.DatabaseURL == "":
		return c, errors.New("GATEWAY_DATABASE_URL is not set")
	case dsnHost(c.DatabaseURL) == "":
		return c, errors.New("GATEWAY_DATABASE_URL must look like postgresql://rakancode_gateway:PASSWORD@HOST/rakancode_crm?sslmode=require (" + dsnShape(c.DatabaseURL) + ")")
	case len(c.Secret) < 32:
		return c, errors.New("GATEWAY_SECRET is missing or shorter than 32 characters")
	case !strings.HasPrefix(c.CallbackURL, "https://") && !strings.HasPrefix(c.CallbackURL, "http://"):
		return c, errors.New("CALLBACK_URL is not set")
	}
	return c, nil
}

func main() {
	cfg, err := loadConfig()
	if err != nil {
		log.Fatal("gateway: ", err)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	log.Printf("gateway: database host %s", dsnHost(cfg.DatabaseURL)) // never the password
	db, err := sql.Open("postgres", cfg.DatabaseURL)
	if err != nil {
		log.Fatal("gateway: database: ", err)
	}
	db.SetMaxOpenConns(8)
	// Close idle connections quickly so Neon can suspend the database between messages.
	db.SetMaxIdleConns(2)
	db.SetConnMaxIdleTime(30 * time.Second)
	if err := migrate(ctx, db); err != nil {
		log.Fatal("gateway: database setup: ", err)
	}

	out := NewOutbox(db, cfg.CallbackURL, cfg.Secret)
	mgr, err := NewManager(ctx, db, cfg, out)
	if err != nil {
		log.Fatal("gateway: whatsapp store: ", err)
	}
	go out.Run(ctx)
	mgr.Start(ctx)

	srv := &http.Server{Addr: ":" + cfg.Port, Handler: NewAPI(mgr, cfg.Secret), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		<-ctx.Done()
		log.Print("gateway: stopping")
		sctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = srv.Shutdown(sctx)
		mgr.Close()
	}()
	log.Printf("gateway: listening on :%s", cfg.Port)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal("gateway: ", err)
	}
}

// migrate creates the gateway's own tables (next to whatsmeow's, in the role's default schema).
func migrate(ctx context.Context, db *sql.DB) error {
	_, err := db.ExecContext(ctx, `
CREATE TABLE IF NOT EXISTS rc_links (
  account_id  text PRIMARY KEY,
  phone       text NOT NULL,
  jid         text,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rc_outbox (
  id          bigserial PRIMARY KEY,
  body        jsonb NOT NULL,
  attempts    int NOT NULL DEFAULT 0,
  next_at     timestamptz NOT NULL DEFAULT now(),
  last_error  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);`)
	return err
}

// cleanDSN forgives what people paste from Neon's Connect box: spaces, quotes, a leading "psql".
func cleanDSN(s string) string {
	s = strings.TrimSpace(s)
	s = strings.TrimSpace(strings.TrimPrefix(s, "psql"))
	s = strings.Trim(s, `'"`+" \n\r\t")
	return encodePassword(s)
}

// encodePassword makes an address valid when its password has characters like # ? / % @ written plainly:
// everything between "user:" and the last "@" is the password, and it is URL-encoded.
func encodePassword(s string) string {
	if _, err := url.Parse(s); err == nil && strings.Count(s, "@") == 1 {
		return s
	}
	scheme, rest, ok := strings.Cut(s, "://")
	if !ok {
		return s
	}
	at := strings.LastIndex(rest, "@")
	if at < 0 {
		return s
	}
	user, pass, ok := strings.Cut(rest[:at], ":")
	if !ok {
		return s
	}
	return scheme + "://" + url.UserPassword(user, pass).String() + "@" + rest[at+1:]
}

// dsnShape describes what is wrong with a database address without revealing it (no password, no host).
func dsnShape(dsn string) string {
	var notes []string
	notes = append(notes, fmt.Sprintf("%d characters", len(dsn)))
	low := strings.ToLower(dsn)
	if !strings.HasPrefix(low, "postgresql://") && !strings.HasPrefix(low, "postgres://") {
		if i := strings.Index(low, "postgres"); i > 0 {
			notes = append(notes, fmt.Sprintf("has %d extra characters before postgresql://", i))
		} else {
			notes = append(notes, "does not start with postgresql://")
		}
	}
	if strings.ContainsAny(dsn, " \t\n") {
		notes = append(notes, "contains spaces or line breaks")
	}
	if strings.Contains(dsn, "YOUR_PASSWORD") || strings.Contains(dsn, "REPLACE_WITH") {
		notes = append(notes, "still has the placeholder instead of the password")
	}
	if n := strings.Count(dsn, "@"); n != 1 {
		notes = append(notes, fmt.Sprintf("has %d @ signs (expected 1; a password with @ must be written %%40)", n))
	}
	if _, err := url.Parse(dsn); err != nil {
		notes = append(notes, "is not a valid address (a password with / ? # % : must be URL-encoded)")
	}
	return strings.Join(notes, "; ")
}

// dsnHost is the database host of a postgres:// URL ("" when it isn't one), for checks and logs.
func dsnHost(dsn string) string {
	u, err := url.Parse(dsn)
	if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") {
		return ""
	}
	return u.Hostname()
}

func digits(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}
