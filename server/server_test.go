package main

import (
	"crypto/tls"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/hub"
	"github.com/dasdy/hat-game/server/internal/testutil"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
)

// newTestServer builds the HTTP handler with its own registry and hub for tests that only
// need the static/JSON routes.
func newTestServer() http.Handler {
	return testHandler(registry.NewRegistry(), hub.New())
}

func TestHealthEndpoint(t *testing.T) {
	t.Parallel()
	req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/health", nil)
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
	req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/", nil)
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
	reg := registry.NewRegistry()
	handler := testHandler(reg, hub.New())

	req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/api/games", nil)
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
	if reg.Len() != 1 {
		t.Fatalf("registry has %d games, want 1", reg.Len())
	}
}

func TestCreateGameEndpointAcceptsTimingParams(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	handler := testHandler(reg, hub.New())

	req := httptest.NewRequestWithContext(
		t.Context(),
		http.MethodPost,
		"/api/games",
		strings.NewReader(`{"turnDurationsSec":[3,4,5],"intermissionDurationSec":2}`),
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
	game := reg.Get(body["id"])
	if want := (domain.TurnDurations{3 * time.Second, 4 * time.Second, 5 * time.Second}); game.TurnDurations != want {
		t.Fatalf("TurnDurations = %v, want %v", game.TurnDurations, want)
	}
	if game.IntermissionDuration != 2*time.Second {
		t.Fatalf("IntermissionDuration = %v, want 2s", game.IntermissionDuration)
	}
}

func TestCreateGameEndpointRejectsInvalidTimingParams(t *testing.T) {
	t.Parallel()
	handler := testHandler(registry.NewRegistry(), hub.New())

	req := httptest.NewRequestWithContext(
		t.Context(), http.MethodPost, "/api/games", strings.NewReader(`{"turnDurationsSec":[3,0,3]}`),
	)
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
	if body["code"] != domain.SettingsBoundsCode {
		t.Fatalf("error code = %q, want %s", body["code"], domain.SettingsBoundsCode)
	}
}

func TestResolveCodeEndpoint(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	handler := testHandler(reg, hub.New())
	game := testutil.MustCreate(t, reg)

	// A known code (lowercased here to confirm case-insensitive lookup) resolves to its id.
	req := httptest.NewRequestWithContext(
		t.Context(), http.MethodGet, "/api/games?code="+strings.ToLower(game.JoinCode), nil,
	)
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
	req = httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/games?code=ZZZZZ", nil)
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
	req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/api/games", nil)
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
	req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/api/games", nil)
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
	req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/some/client/route", nil)
	rec := httptest.NewRecorder()
	newTestServer().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if !strings.Contains(rec.Body.String(), "Hat") {
		t.Fatalf("SPA fallback did not serve index.html")
	}
}

func TestEntryPointsRevalidate(t *testing.T) {
	t.Parallel()
	// index.html and the service worker keep stable names, so they must never be
	// cached without revalidation, or browsers can pin an old build.
	for _, path := range []string{"/", "/index.html", "/sw.js"} {
		req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, path, nil)
		rec := httptest.NewRecorder()
		newTestServer().ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("%s: status = %d, want %d", path, rec.Code, http.StatusOK)
		}
		if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
			t.Fatalf("%s: Cache-Control = %q, want %q", path, got, "no-cache")
		}
		if rec.Header().Get("ETag") == "" {
			t.Fatalf("%s: missing ETag", path)
		}
	}
}

func TestHashedAssetsAreImmutable(t *testing.T) {
	t.Parallel()
	entries, err := os.ReadDir("static/assets")
	if err != nil {
		t.Fatalf("read static/assets: %v", err)
	}
	if len(entries) == 0 {
		t.Fatal("no built assets to test; run the web build first")
	}
	path := "/assets/" + entries[0].Name()
	req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, path, nil)
	rec := httptest.NewRecorder()
	newTestServer().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("%s: status = %d, want %d", path, rec.Code, http.StatusOK)
	}
	if got := rec.Header().Get("Cache-Control"); got != "public, max-age=31536000, immutable" {
		t.Fatalf("%s: Cache-Control = %q, want immutable", path, got)
	}
}

func TestETagServes304(t *testing.T) {
	t.Parallel()
	req := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/index.html", nil)
	rec := httptest.NewRecorder()
	newTestServer().ServeHTTP(rec, req)
	etag := rec.Header().Get("ETag")
	if etag == "" {
		t.Fatal("index.html served without ETag")
	}

	req = httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/index.html", nil)
	req.Header.Set("If-None-Match", etag)
	rec = httptest.NewRecorder()
	newTestServer().ServeHTTP(rec, req)
	if rec.Code != http.StatusNotModified {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusNotModified)
	}
}

//nolint:paralleltest // captures the package logger; parallel runs race on the global and lose log lines
func TestClientErrorEndpoint(t *testing.T) {
	buf, restore := testutil.LogBuffer(t)
	defer restore()

	handler := newTestServer()
	body := `{"message":"test failure","gameId":"g1"}`
	req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/api/client-error", strings.NewReader(body))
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
	req := httptest.NewRequestWithContext(
		t.Context(), http.MethodPost, "/api/client-error", strings.NewReader(`{"message":"`+body+`"}`),
	)
	rec := httptest.NewRecorder()
	newTestServer().ServeHTTP(rec, req)

	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusRequestEntityTooLarge)
	}
}
