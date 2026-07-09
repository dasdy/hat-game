package main

import (
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/gorilla/websocket"
)

// drainConn reads and discards every server message on conn until the socket errors (e.g. the
// server closes it). A flood test must keep reading, or the connection's 16-slot send buffer fills
// and enqueue closes it via buffer overflow rather than the command rate limiter under test.
func drainConn(conn *websocket.Conn) {
	go func() {
		for {
			if _, _, err := conn.ReadMessage(); err != nil {
				return
			}
		}
	}()
}

// floodCommands writes count frames of cmdType as fast as it can, stopping early if a write fails
// (the server has closed the socket). It bypasses sendCommand so a mid-flood close is not a test
// failure — the close is the expected outcome.
func floodCommands(t *testing.T, conn *websocket.Conn, cmdType string, count int) {
	t.Helper()
	frame, err := json.Marshal(command{Type: cmdType})
	if err != nil {
		t.Fatalf("marshal %s frame: %v", cmdType, err)
	}
	for range count {
		if err := conn.WriteMessage(websocket.TextMessage, frame); err != nil {
			return
		}
	}
}

// TestWSCommandFloodClosesConnectionWithoutLeak pins issue 81: an already-open socket streaming
// non-stroke commands past the per-connection bucket trips the strike counter, the server closes
// that one socket, and its seat is released exactly like any disconnect — no panic, no leak, and
// the rest of the process keeps serving.
func TestWSCommandFloodClosesConnectionWithoutLeak(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(testHandler(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := mustCreate(t, registry)

	// A watcher stays connected to observe the held-seat drop and to prove the process survives.
	watcher := dialGame(t, srv, game.ID)
	expect(t, watcher, eventSnapshot)
	sendCommand(t, watcher, "join", joinCmd{Nickname: "Mara"})
	expect(t, watcher, eventWelcome)
	expect(t, watcher, eventPlayerJoined)

	// The victim joins synchronously (so we capture its id), then hands its socket to a draining
	// reader before flooding — otherwise the reply backlog, not the rate limiter, would close it.
	victim := dialGame(t, srv, game.ID)
	expect(t, victim, eventSnapshot)
	sendCommand(t, victim, "join", joinCmd{Nickname: "Theo"})
	victimID := asString(t, payloadMap(t, expect(t, victim, eventWelcome))["playerId"])
	expect(t, watcher, eventPlayerJoined) // victim's join
	drainConn(victim)

	// Well past burst (40) + strike limit (10): the bucket empties, strikes accumulate, and the
	// socket is closed on the tenth dropped command.
	floodCommands(t, victim, "requestSnapshot", 5*(int(commandBurst)+commandStrikeLimit))

	// The seat is released like any disconnect (no leak): the watcher sees the held seat drop.
	if gone := payloadMap(t, expect(t, watcher, eventPlayerDisconnected)); gone["playerId"] != victimID {
		t.Fatalf("playerDisconnected id = %v, want %v", gone["playerId"], victimID)
	}
	if p := registry.Get(game.ID).playerByID(victimID); p == nil || p.Connected {
		t.Fatalf("victim seat = %+v, want a held disconnected seat", p)
	}

	// The process is healthy: a fresh client still gets a snapshot.
	probe := dialGame(t, srv, game.ID)
	expect(t, probe, eventSnapshot)
}

// TestWSStrokeCommandsExemptFromRateLimit pins the drawing-Round exemption (issue 81): stroke
// commands bypass the per-connection bucket (they carry their own per-Game point bucket), so a
// high-cadence stroke stream never trips the strike counter and the socket stays open — even for a
// non-Describer whose strokes are rejected by the handler. A comparable non-stroke flood would
// close the socket (see TestWSCommandFloodClosesConnectionWithoutLeak).
func TestWSStrokeCommandsExemptFromRateLimit(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(testHandler(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := mustCreate(t, registry)

	conn := dialGame(t, srv, game.ID)
	expect(t, conn, eventSnapshot)
	sendCommand(t, conn, "join", joinCmd{Nickname: "Mara"})
	playerID := asString(t, payloadMap(t, expect(t, conn, eventWelcome))["playerId"])
	expect(t, conn, eventPlayerJoined)
	drainConn(conn)

	// Far more stroke frames than would trip the non-stroke bucket. They are exempt, so no strike
	// ever accrues and the socket must stay open.
	floodCommands(t, conn, "strokeStart", 20*(int(commandBurst)+commandStrikeLimit))

	// A round-trip after the flood proves the socket is still alive: the seat is still connected.
	if p := registry.Get(game.ID).playerByID(playerID); p == nil || !p.Connected {
		t.Fatalf("seat = %+v, want a live connected seat after a stroke flood", p)
	}
}
