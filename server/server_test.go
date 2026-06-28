package main

import (
	"crypto/tls"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// newTestServer builds the HTTP handler with its own registry and hub for tests that only
// need the static/JSON routes.
func newTestServer() http.Handler {
	return testHandler(NewRegistry(), NewHub())
}

func TestHealthEndpoint(t *testing.T) {
	t.Parallel()
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	rec := httptest.NewRecorder()
	newTestServer().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}

	var body map[string]string
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decode body: %v", err)
	}
	if body["status"] != "ok" {
		t.Fatalf("status = %q, want %q", body["status"], "ok")
	}
}

func TestIndexServed(t *testing.T) {
	t.Parallel()
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	rec := httptest.NewRecorder()
	newTestServer().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if !strings.Contains(rec.Body.String(), "Hat") {
		t.Fatalf("body does not contain Hat heading")
	}
}

func TestCreateGameEndpoint(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	handler := testHandler(registry, NewHub())

	req := httptest.NewRequest(http.MethodPost, "/api/games", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	var body map[string]string
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decode body: %v", err)
	}
	if body["id"] == "" || body["joinCode"] == "" {
		t.Fatalf("expected non-empty id and joinCode, got %v", body)
	}
	if !strings.Contains(body["link"], body["joinCode"]) {
		t.Fatalf("share link %q does not embed join code %q", body["link"], body["joinCode"])
	}
	if registry.Len() != 1 {
		t.Fatalf("registry has %d games, want 1", registry.Len())
	}
}

func TestCreateGameEndpointAcceptsTimingParams(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	handler := testHandler(registry, NewHub())

	req := httptest.NewRequest(
		http.MethodPost,
		"/api/games",
		strings.NewReader(`{"turnDurationSec":3,"intermissionDurationSec":2}`),
	)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	var body map[string]string
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decode body: %v", err)
	}
	game := registry.Get(body["id"])
	if game.TurnDuration != 3*time.Second {
		t.Fatalf("TurnDuration = %v, want 3s", game.TurnDuration)
	}
	if game.IntermissionDuration != 2*time.Second {
		t.Fatalf("IntermissionDuration = %v, want 2s", game.IntermissionDuration)
	}
}

func TestCreateGameEndpointRejectsInvalidTimingParams(t *testing.T) {
	t.Parallel()
	handler := testHandler(NewRegistry(), NewHub())

	req := httptest.NewRequest(http.MethodPost, "/api/games", strings.NewReader(`{"turnDurationSec":0}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusBadRequest)
	}
	var body map[string]string
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decode body: %v", err)
	}
	if body["code"] != settingsBoundsCode {
		t.Fatalf("error code = %q, want %s", body["code"], settingsBoundsCode)
	}
}

func TestResolveCodeEndpoint(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	handler := testHandler(registry, NewHub())
	game := mustCreate(t, registry)

	// A known code (lowercased here to confirm case-insensitive lookup) resolves to its id.
	req := httptest.NewRequest(http.MethodGet, "/api/games?code="+strings.ToLower(game.JoinCode), nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	var body map[string]string
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decode body: %v", err)
	}
	if body["id"] != game.ID {
		t.Fatalf("resolved id = %q, want %q", body["id"], game.ID)
	}

	// An unknown code is a 404 with a stable error code.
	req = httptest.NewRequest(http.MethodGet, "/api/games?code=ZZZZZ", nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusNotFound)
	}
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decode body: %v", err)
	}
	if body["code"] != "GAME_NOT_FOUND" {
		t.Fatalf("error code = %q, want GAME_NOT_FOUND", body["code"])
	}
}

func TestShareLinkHonorsForwardedProto(t *testing.T) {
	t.Parallel()
	req := httptest.NewRequest(http.MethodPost, "/api/games", nil)
	req.Host = "hat.example.com"
	req.Header.Set("X-Forwarded-Proto", "https")
	got := shareLink(req, "HATX7")
	want := "https://hat.example.com/?code=HATX7"
	if got != want {
		t.Fatalf("shareLink = %q, want %q", got, want)
	}
}

func TestShareLinkUsesHTTPSWhenTLS(t *testing.T) {
	t.Parallel()
	req := httptest.NewRequest(http.MethodPost, "/api/games", nil)
	req.Host = "hat.example.com"
	req.TLS = &tls.ConnectionState{} //nolint:exhaustruct // only Scheme matters here
	got := shareLink(req, "HATX7")
	want := "https://hat.example.com/?code=HATX7"
	if got != want {
		t.Fatalf("shareLink = %q, want %q", got, want)
	}
}

func TestSPAFallback(t *testing.T) {
	t.Parallel()
	req := httptest.NewRequest(http.MethodGet, "/some/client/route", nil)
	rec := httptest.NewRecorder()
	newTestServer().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if !strings.Contains(rec.Body.String(), "Hat") {
		t.Fatalf("SPA fallback did not serve index.html")
	}
}

//nolint:paralleltest // captures the package logger; parallel runs race on the global and lose log lines
func TestClientErrorEndpoint(t *testing.T) {
	buf, restore := testLogBuffer(t)
	defer restore()

	handler := newTestServer()
	body := `{"message":"test failure","gameId":"g1"}`
	req := httptest.NewRequest(http.MethodPost, "/api/client-error", strings.NewReader(body))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusNoContent)
	}
	if !strings.Contains(buf.String(), "client error") || !strings.Contains(buf.String(), "test failure") {
		t.Fatalf("log = %q, want client error with message", buf.String())
	}
}

func TestClientErrorEndpointRejectsOversizedBody(t *testing.T) {
	t.Parallel()
	body := strings.Repeat("x", maxClientErrorBody+1)
	req := httptest.NewRequest(http.MethodPost, "/api/client-error", strings.NewReader(`{"message":"`+body+`"}`))
	rec := httptest.NewRecorder()
	newTestServer().ServeHTTP(rec, req)

	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusRequestEntityTooLarge)
	}
}
