package main

// The composition tests for what main owns: connecting the background sweepers to the hub's
// game-event fan-out. Before ADR 0013 phase 3 the transport tests asserted this wiring directly,
// because main.go and hub.go shared a package. They no longer can — a hub test cannot see a
// Reaper — so the coverage lives here, next to the code that does the wiring.

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/hub"
	"github.com/dasdy/hat-game/server/internal/testutil"
	"github.com/dasdy/hat-game/server/registry"
	"github.com/gorilla/websocket"
)

// wireEnvelope is the sliver of the server→client envelope these tests assert on. The full type
// is hub's (server/hub/protocol.go); reading the type off the wire keeps this test on the
// exported HTTP surface instead of reaching into the transport package.
type wireEnvelope struct {
	Seq  uint64 `json:"seq"`
	Type string `json:"type"`
}

func dialWS(t *testing.T, srv *httptest.Server, gameID string) *websocket.Conn {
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

func readWireEnvelope(t *testing.T, conn *websocket.Conn) wireEnvelope {
	t.Helper()
	if err := conn.SetReadDeadline(time.Now().Add(2 * time.Second)); err != nil {
		t.Fatalf("set read deadline: %v", err)
	}
	_, raw, err := conn.ReadMessage()
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	var env wireEnvelope
	if err := json.Unmarshal(raw, &env); err != nil {
		t.Fatalf("unmarshal envelope: %v", err)
	}
	return env
}

// TestWireSweepersPlugsInEveryCallback fails when a sweeper grows a hook that main forgets to
// wire. Each nil check names a broadcast a player would silently never receive.
func TestWireSweepersPlugsInEveryCallback(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	transport := hub.New()
	reaper := NewReaper(reg)
	turnClock := NewTurnClock(reg)

	wireSweepers(reaper, turnClock, transport.Events())

	if reaper.onReap == nil {
		t.Error("Reaper.OnReap not wired: a reaped Game would never push gameEnded")
	}
	if reaper.onHostChanged == nil {
		t.Error("Reaper.OnHostChanged not wired: a lapsed Host grace would never push hostChanged")
	}
	if turnClock.onTurnEnded == nil {
		t.Error("TurnClock.OnTurnEnded not wired: a lapsed Turn would never push turnRecap")
	}
	if turnClock.onRecapConfirmed == nil {
		t.Error("TurnClock.OnRecapConfirmed not wired: an auto-confirmed recap would never push")
	}
	if turnClock.onRoundStarted == nil {
		t.Error("TurnClock.OnRoundStarted not wired: a lapsed intermission would never push roundStarted")
	}
}

// TestReapedGameReachesConnectedClient drives the wiring end to end: a reaper sweep past the
// pre-play TTL must reach a live socket as the terminal gameEnded. This is the assertion that
// spans both packages, so neither one alone can make it.
func TestReapedGameReachesConnectedClient(t *testing.T) {
	t.Parallel()
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(created)
	transport := hub.New()
	reaper := NewReaper(reg)
	turnClock := NewTurnClock(reg)
	wireSweepers(reaper, turnClock, transport.Events())
	reaper.now = func() time.Time { return created.Add(preplayTTL + time.Second) }

	srv := httptest.NewServer(testHandler(reg, transport))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	conn := dialWS(t, srv, game.ID)
	if env := readWireEnvelope(t, conn); env.Type != "snapshot" {
		t.Fatalf("first message = %q, want snapshot", env.Type)
	}

	if n := reaper.sweep(); n != 1 {
		t.Fatalf("reaped %d, want 1", n)
	}

	env := readWireEnvelope(t, conn)
	if env.Type != "gameEnded" {
		t.Fatalf("message type = %q, want gameEnded", env.Type)
	}
	if env.Seq == 0 {
		t.Fatal("gameEnded seq = 0, want a sequenced delta")
	}
}
