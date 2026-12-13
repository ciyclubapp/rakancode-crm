package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"
)

// The API is reached only from the CRM's Worker, through Cloudflare (the container has no public
// address). Every call except /ping still carries the shared secret.
//
//	GET  /ping                       liveness (no secret)
//	GET  /links                      every number and its state
//	GET  /links/{id}                 one number, with the current QR or pairing code while pairing
//	POST /links/{id}/link            {"phone": "60108106870", "method": "qr" | "code"}
//	POST /links/{id}/unlink
//	POST /links/{id}/send            {"to": "60123456789", "text": "..."} → {"message_id": "..."}

var accountIDPattern = regexp.MustCompile(`^[0-9a-f-]{36}$`)

func NewAPI(g Gateway, secret string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /ping", func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte("ok")) })
	mux.HandleFunc("GET /links", func(w http.ResponseWriter, _ *http.Request) { reply(w, 200, map[string]any{"links": g.All()}) })
	mux.HandleFunc("GET /links/{id}", func(w http.ResponseWriter, r *http.Request) {
		v, ok := g.View(r.PathValue("id"))
		if !ok {
			fail(w, 404, ErrUnknownLink)
			return
		}
		reply(w, 200, v)
	})
	mux.HandleFunc("POST /links/{id}/link", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Phone, Method string }
		if !decode(w, r, &in) {
			return
		}
		if in.Method != "qr" && in.Method != "code" {
			fail(w, 400, errors.New(`method is "qr" or "code"`))
			return
		}
		v, err := g.Link(r.Context(), r.PathValue("id"), in.Phone, in.Method)
		if err != nil {
			fail(w, status(err), err)
			return
		}
		reply(w, 200, v)
	})
	mux.HandleFunc("POST /links/{id}/unlink", func(w http.ResponseWriter, r *http.Request) {
		if err := g.Unlink(r.Context(), r.PathValue("id")); err != nil {
			fail(w, status(err), err)
			return
		}
		reply(w, 200, map[string]bool{"ok": true})
	})
	mux.HandleFunc("POST /links/{id}/send", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ To, Text string }
		if !decode(w, r, &in) {
			return
		}
		in.Text = strings.TrimSpace(in.Text)
		if in.Text == "" || len([]rune(in.Text)) > 4096 {
			fail(w, 400, errors.New("text is 1 to 4,096 characters"))
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 45*time.Second)
		defer cancel()
		id, err := g.Send(ctx, r.PathValue("id"), in.To, in.Text)
		if err != nil {
			fail(w, status(err), err)
			return
		}
		reply(w, 200, map[string]string{"message_id": id})
	})
	return guard(secret, mux)
}

func guard(secret string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/ping" {
			if subtle.ConstantTimeCompare([]byte(r.Header.Get("x-gateway-key")), []byte(secret)) != 1 {
				fail(w, 401, errors.New("not allowed"))
				return
			}
			if id := r.PathValue("id"); id == "" && strings.HasPrefix(r.URL.Path, "/links/") {
				parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/links/"), "/")
				if !accountIDPattern.MatchString(parts[0]) {
					fail(w, 400, errors.New("bad account id"))
					return
				}
			}
		}
		next.ServeHTTP(w, r)
	})
}

func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	if err := json.NewDecoder(r.Body).Decode(v); err != nil {
		fail(w, 400, errors.New("bad JSON"))
		return false
	}
	return true
}

func status(err error) int {
	switch {
	case errors.Is(err, ErrUnknownLink):
		return 404
	case errors.Is(err, ErrNeverLink), errors.Is(err, ErrBadNumber):
		return 400
	case errors.Is(err, ErrBusy), errors.Is(err, ErrNotLinked), errors.Is(err, ErrNotReady):
		return 409
	}
	return 502
}

func reply(w http.ResponseWriter, code int, v any) {
	w.Header().Set("content-type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, code int, err error) {
	reply(w, code, map[string]string{"error": err.Error()})
}
