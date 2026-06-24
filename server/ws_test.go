package main

import (
	"encoding/json"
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

	payload := payloadMap(t, expect(t, conn, eventSnapshot))
	if payload["id"] != game.ID {
		t.Fatalf("snapshot id = %v, want %s", payload["id"], game.ID)
	}
	if payload["stage"] != StageConfiguration.String() {
		t.Fatalf("snapshot stage = %v, want %s", payload["stage"], StageConfiguration)
	}
	players, isArray := payload["players"].([]any)
	if !isArray || len(players) != 0 {
		t.Fatalf("snapshot players = %v, want an empty array", payload["players"])
	}
}

// sendCommand writes a client command frame to the connection.
func sendCommand(t *testing.T, conn *websocket.Conn, cmdType string, payload any) {
	t.Helper()
	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal payload: %v", err)
	}
	if err := conn.WriteJSON(command{Type: cmdType, Payload: raw}); err != nil {
		t.Fatalf("write %s command: %v", cmdType, err)
	}
}

// expect reads one envelope and asserts its type, returning it for further inspection.
func expect(t *testing.T, conn *websocket.Conn, wantType string) envelope {
	t.Helper()
	env := readEnvelope(t, conn)
	if env.Type != wantType {
		t.Fatalf("message type = %q, want %q", env.Type, wantType)
	}
	return env
}

// asObject asserts a decoded JSON value is an object and returns it.
func asObject(t *testing.T, value any) map[string]any {
	t.Helper()
	object, isObject := value.(map[string]any)
	if !isObject {
		t.Fatalf("value = %T, want object", value)
	}
	return object
}

// payloadMap asserts an envelope payload is a JSON object and returns it.
func payloadMap(t *testing.T, env envelope) map[string]any {
	t.Helper()
	return asObject(t, env.Payload)
}

func TestWSJoinWelcomesAndBroadcastsRoster(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()

	// First client joins: drains its snapshot, then receives a private welcome (with a rejoin
	// token) and the broadcast playerJoined.
	host := dialGame(t, srv, game.ID)
	expect(t, host, eventSnapshot)
	sendCommand(t, host, "join", joinCmd{Nickname: "Mara"})

	welcome := payloadMap(t, expect(t, host, eventWelcome))
	if welcome["playerId"] == "" || welcome["rejoinToken"] == "" {
		t.Fatalf("welcome missing identity/token: %v", welcome)
	}
	if joined := expect(t, host, eventPlayerJoined); joined.Seq == 0 {
		t.Fatalf("playerJoined seq = 0, want > 0")
	}

	// A second client already in the lobby sees the next join as a live roster delta.
	guest := dialGame(t, srv, game.ID)
	expect(t, guest, eventSnapshot)
	sendCommand(t, guest, "join", joinCmd{Nickname: "Theo"})

	// host receives guest's playerJoined (the guest's own welcome stays on the guest socket).
	guestPlayer := asObject(t, payloadMap(t, expect(t, host, eventPlayerJoined))["player"])
	if guestPlayer["nickname"] != "Theo" || guestPlayer["isHost"] != false {
		t.Fatalf("guest roster entry = %v, want non-host Theo", guestPlayer)
	}
}

func TestWSPlayerLeftOnDisconnect(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()

	host := dialGame(t, srv, game.ID)
	expect(t, host, eventSnapshot)
	sendCommand(t, host, "join", joinCmd{Nickname: "Mara"})
	expect(t, host, eventWelcome)
	expect(t, host, eventPlayerJoined)

	guest := dialGame(t, srv, game.ID)
	expect(t, guest, eventSnapshot)
	sendCommand(t, guest, "join", joinCmd{Nickname: "Theo"})
	guestID := payloadMap(t, expect(t, guest, eventWelcome))["playerId"]
	expect(t, host, eventPlayerJoined) // guest's playerJoined

	// The guest drops; the host must see a playerLeft naming the departed player.
	if err := guest.Close(); err != nil {
		t.Fatalf("close guest: %v", err)
	}
	if left := payloadMap(t, expect(t, host, eventPlayerLeft)); left["playerId"] != guestID {
		t.Fatalf("playerLeft id = %v, want %v", left["playerId"], guestID)
	}
}

func TestWSRequestSnapshotReturnsCurrentRoster(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()
	conn := dialGame(t, srv, game.ID)
	expect(t, conn, eventSnapshot)
	sendCommand(t, conn, "join", joinCmd{Nickname: "Mara"})
	expect(t, conn, eventWelcome)
	joined := expect(t, conn, eventPlayerJoined)

	// A resnapshot (the gap-recovery path) reflects the roster at the current high-water seq.
	sendCommand(t, conn, "requestSnapshot", struct{}{})
	snap := expect(t, conn, eventSnapshot)
	if snap.Seq != joined.Seq {
		t.Fatalf("resnapshot seq = %d, want current high-water %d", snap.Seq, joined.Seq)
	}
	players, isArray := payloadMap(t, snap)["players"].([]any)
	if !isArray || len(players) != 1 {
		t.Fatalf("resnapshot players = %v, want 1", payloadMap(t, snap)["players"])
	}
}

func TestWSRejectsOutOfStageJoin(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()
	registry.Get(game.ID).Stage = StagePlay

	conn := dialGame(t, srv, game.ID)
	expect(t, conn, eventSnapshot)
	sendCommand(t, conn, "join", joinCmd{Nickname: "Mara"})

	if payload := payloadMap(t, expect(t, conn, eventError)); payload["code"] != "WRONG_STAGE" {
		t.Fatalf("error code = %v, want WRONG_STAGE", payload["code"])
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
