package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/hub"
	"github.com/dasdy/hat-game/server/internal/testutil"

	"github.com/dasdy/hat-game/server/registry"
)

const testRemoteAddr = "203.0.113.1:1234"

func TestLoadSecurityConfig(t *testing.T) {
	t.Setenv("HAT_ALLOWED_ORIGINS", "https://hat.example.com, https://other.example.com")
	t.Setenv("HAT_TRUST_PROXY", "true")

	cfg := LoadSecurityConfig()
	if !cfg.TrustProxy {
		t.Fatal("TrustProxy = false, want true")
	}
	if len(cfg.AllowedOrigins) != 2 {
		t.Fatalf("AllowedOrigins = %v, want 2 entries", cfg.AllowedOrigins)
	}
	if cfg.AllowedOrigins[0] != "https://hat.example.com" {
		t.Fatalf("first origin = %q", cfg.AllowedOrigins[0])
	}
}

func TestClientIPTrustProxy(t *testing.T) {
	t.Parallel()
	sec := NewSecurity(SecurityConfig{TrustProxy: true})

	req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/games?code=ZZZZZZ", nil)
	req.RemoteAddr = testRemoteAddr
	req.Header.Set("X-Forwarded-For", "10.0.0.1, 198.51.100.2")
	if got := sec.ClientIP(req); got != "198.51.100.2" {
		t.Fatalf("ClientIP = %q, want rightmost forwarded hop", got)
	}

	req = httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/games?code=ZZZZZZ", nil)
	req.RemoteAddr = testRemoteAddr
	req.Header.Set("Cf-Connecting-Ip", "192.0.2.9")
	if got := sec.ClientIP(req); got != "192.0.2.9" {
		t.Fatalf("ClientIP = %q, want Cf-Connecting-Ip", got)
	}
}

func TestAllowOrigin(t *testing.T) {
	t.Parallel()
	permissive := NewSecurity(SecurityConfig{})
	req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/ws", nil)
	req.Header.Set("Origin", "https://evil.example")
	if !permissive.AllowOrigin(req) {
		t.Fatal("empty AllowedOrigins should allow any origin")
	}

	strict := NewSecurity(SecurityConfig{AllowedOrigins: []string{"https://hat.example.com"}})
	req.Header.Set("Origin", "https://hat.example.com")
	if !strict.AllowOrigin(req) {
		t.Fatal("expected allowed origin to pass")
	}
	req.Header.Set("Origin", "https://evil.example")
	if strict.AllowOrigin(req) {
		t.Fatal("expected disallowed origin to fail")
	}
}

func TestCreateGameRateLimit(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	handler := testHandler(reg, hub.New())

	for range createBurst {
		req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/api/games", nil)
		req.RemoteAddr = "203.0.113.9:1234"
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", rec.Code)
		}
	}

	req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/api/games", nil)
	req.RemoteAddr = "203.0.113.9:1234"
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, want 429", rec.Code)
	}
	var body map[string]string
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decode body: %v", err)
	}
	if body["code"] != rateLimitedCode {
		t.Fatalf("code = %q, want %s", body["code"], rateLimitedCode)
	}
}

func TestResolveCodeJoinFailureBackoff(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	handler := testHandler(reg, hub.New())
	clientAddr := "203.0.113.42:1234"
	code := "ZZZZZZ"

	for range joinFailureThreshold {
		req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/games?code="+code, nil)
		req.RemoteAddr = clientAddr
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("status = %d, want 404", rec.Code)
		}
	}

	req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/games?code="+code, nil)
	req.RemoteAddr = clientAddr
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, want 429 after repeated failures", rec.Code)
	}
}

func TestJoinFailureSuccessResetsBackoff(t *testing.T) {
	t.Parallel()
	sec := NewSecurity(SecurityConfig{})
	sec.JoinFailures.now = time.Now
	clientIP := "203.0.113.7"
	code := "BADBAD"
	for range joinFailureThreshold - 1 {
		sec.JoinFailures.RecordFailure(clientIP, code)
	}
	sec.JoinFailures.RecordSuccess(clientIP, code)
	sec.JoinFailures.RecordFailure(clientIP, code)
	if sec.JoinFailures.IsLockedOut(clientIP, code) {
		t.Fatal("success should reset failure counter")
	}
}

func TestJoinFailureEntryEviction(t *testing.T) {
	t.Parallel()
	tracker := NewJoinFailureTracker()
	now := time.Now()
	tracker.now = func() time.Time { return now }
	tracker.RecordFailure("203.0.113.1", "AAAAAA")
	now = now.Add(limiterStaleAfter + time.Second)
	if tracker.IsLockedOut("203.0.113.1", "AAAAAA") {
		t.Fatal("stale entry should be evicted before lockout check")
	}
	for range joinFailureThreshold - 1 {
		tracker.RecordFailure("203.0.113.1", "AAAAAA")
	}
	if tracker.IsLockedOut("203.0.113.1", "AAAAAA") {
		t.Fatal("evicted tracker should need a full failure window again")
	}
}

func TestWSOriginRejected(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	game := testutil.MustCreate(t, reg)
	sec := NewSecurity(SecurityConfig{AllowedOrigins: []string{"https://hat.example.com"}})
	handler := newServer(reg, hub.New(), sec)

	req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/ws?game="+game.ID, nil)
	req.Header.Set("Connection", "Upgrade")
	req.Header.Set("Upgrade", "websocket")
	req.Header.Set("Sec-WebSocket-Version", "13")
	req.Header.Set("Sec-WebSocket-Key", "dGhlIHNhbXBsZSBub25jZQ==")
	req.Header.Set("Origin", "https://evil.example")
	req.RemoteAddr = testRemoteAddr
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), "Forbidden") {
		t.Fatalf("body = %q, want forbidden response", rec.Body.String())
	}
}
