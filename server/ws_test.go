package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

// dialGame connects a WebSocket client to the /ws endpoint for the given game on a running
// test server. It registers cleanup and fails the test on a dial error.
func dialGame(t *testing.T, srv *httptest.Server, gameID string) *websocket.Conn {
	t.Helper()
	url := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws?game=" + gameID
	conn, resp, err := websocket.DefaultDialer.Dial(url, nil)
	if err != nil {
		t.Fatalf("dial %s: %v", url, err)
	}
	defer func() { _ = resp.Body.Close() }()
	t.Cleanup(func() { _ = conn.Close() })
	return conn
}

// readEnvelope reads one server message within a deadline.
func readEnvelope(t *testing.T, conn *websocket.Conn) envelope {
	t.Helper()
	if err := conn.SetReadDeadline(time.Now().Add(2 * time.Second)); err != nil {
		t.Fatalf("set read deadline: %v", err)
	}
	var env envelope
	if err := conn.ReadJSON(&env); err != nil {
		t.Fatalf("read envelope: %v", err)
	}
	return env
}

func TestWSSendsSnapshotOnConnect(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()
	conn := dialGame(t, srv, game.ID)

	env := readEnvelope(t, conn)
	if env.Type != "snapshot" {
		t.Fatalf("first message type = %q, want snapshot", env.Type)
	}
	payload, ok := env.Payload.(map[string]any)
	if !ok {
		t.Fatalf("snapshot payload = %T, want object", env.Payload)
	}
	if payload["id"] != game.ID {
		t.Fatalf("snapshot id = %v, want %s", payload["id"], game.ID)
	}
	if payload["stage"] != StageConfiguration.String() {
		t.Fatalf("snapshot stage = %v, want %s", payload["stage"], StageConfiguration)
	}
}

func TestWSUnknownGameRejected(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(newServer(NewRegistry(), NewHub()))
	t.Cleanup(srv.Close)

	url := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws?game=nope"
	_, resp, err := websocket.DefaultDialer.Dial(url, nil)
	if err == nil {
		t.Fatalf("dial succeeded for unknown game, want failure")
	}
	if resp == nil || resp.StatusCode != http.StatusNotFound {
		t.Fatalf("status = %v, want %d", resp, http.StatusNotFound)
	}
	defer func() { _ = resp.Body.Close() }()
}

func TestWSGameEndedPushedOnReap(t *testing.T) {
	t.Parallel()
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	registry := withClock(created)
	hub := NewHub()
	srv := httptest.NewServer(newServer(registry, hub))
	t.Cleanup(srv.Close)

	game := registry.Create()
	conn := dialGame(t, srv, game.ID)

	// Drain the initial snapshot.
	if env := readEnvelope(t, conn); env.Type != "snapshot" {
		t.Fatalf("first message type = %q, want snapshot", env.Type)
	}

	// Run a reaper sweep past the pre-play TTL with OnReap wired to the hub, exactly as
	// main.go wires it. The connected client must receive the terminal event.
	reaper := newReaperAt(registry, created.Add(preplayTTL+time.Second))
	reaper.OnReap(hub.GameEnded)
	if n := reaper.sweep(); n != 1 {
		t.Fatalf("reaped %d, want 1", n)
	}

	env := readEnvelope(t, conn)
	if env.Type != "gameEnded" {
		t.Fatalf("message type = %q, want gameEnded", env.Type)
	}
	if env.Seq == 0 {
		t.Fatalf("gameEnded seq = 0, want a monotonic value > 0")
	}
}
