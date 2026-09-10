package hub

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/internal/testutil"

	"github.com/dasdy/hat-game/server/registry"
	"github.com/gorilla/websocket"
)

func TestWSTurnStartedScopesEntryFFAEachDescriber(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 29, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)
	hub := New()
	srv := httptest.NewServer(testHandler(reg, hub))
	t.Cleanup(srv.Close)

	gameID, conns, all := reachFFAPlayWS(t, srv, reg)

	// Rotate through all three Players as Describer within Round 1 by timing each Turn out (issue
	// 75, ADR 0016: emptying the Hat would carry the Turn over to the SAME Player, not rotate). Every
	// Turn asserts the in-hand Entry reaches only its Describer (ADR 0002).
	seenDescribers := make(map[string]bool)
	for turn := 1; turn <= 3; turn++ {
		describerID := reg.Get(gameID).DescriberID
		if seenDescribers[describerID] {
			t.Fatalf("turn %d: Describer %q repeated before all Players described", turn, describerID)
		}
		seenDescribers[describerID] = true

		describer := conns[describerID]
		sendCommand(t, describer, "startTurn", struct{}{})
		assertWSTurnStartedEntryScoping(t, describer, all)
		wsTimeoutTurnEntryScoping(t, reg, hub, gameID, turn, describer, all)
	}
	if len(seenDescribers) != 3 {
		t.Fatalf("saw %d Describers, want 3", len(seenDescribers))
	}
}

// wsTimeoutTurnEntryScoping times the active Turn out so the in-hand Entry is logged as a missed row
// and returns to the Hat on confirm, advancing the rotation to the next Player without ending the
// Round. It asserts the timeout recap keeps the Entry and log Describer-private (ADR 0002).
func wsTimeoutTurnEntryScoping(
	t *testing.T, reg *registry.Registry, hub *Hub, gameID string, turn int,
	describer *websocket.Conn, all []*websocket.Conn,
) {
	t.Helper()
	deadline := reg.Get(gameID).Deadline
	expireTurnsInto(reg, hub, deadline.Add(time.Second))
	assertWSTurnRecapEntryScoping(t, turn, describer, all)
	sendCommand(t, describer, "confirmTurnRecap", struct{}{})
	drainAll(t, eventTurnRecapConfirmed, all...)
}

func assertWSTurnRecapEntryScoping(t *testing.T, turn int, describer *websocket.Conn, all []*websocket.Conn) {
	t.Helper()
	for _, conn := range all {
		recap := payloadMap(t, expect(t, conn, eventTurnRecap))
		if conn == describer {
			if recap["log"] == nil {
				t.Fatalf("turn %d: describer turnRecap missing log", turn)
			}
		} else if _, leaked := recap["log"]; leaked {
			t.Fatalf("turn %d: turnRecap log leaked to non-describer", turn)
		}
		turnView := asObject(t, recap["turn"])
		if _, leaked := turnView["entry"]; leaked {
			t.Fatalf("turn %d: turnRecap leaked Entry to non-describer", turn)
		}
	}
}

func assertWSTurnStartedEntryScoping(t *testing.T, describer *websocket.Conn, all []*websocket.Conn) {
	t.Helper()
	describerTurn := asObject(t, payloadMap(t, expect(t, describer, eventTurnStarted))["turn"])
	if describerTurn["entry"] == nil {
		t.Fatalf("describer turnStarted missing the Entry: %v", describerTurn)
	}
	entry := asObject(t, describerTurn["entry"])
	if entry["text"] != "Marie Curie" {
		t.Fatalf("describer Entry text = %v, want Marie Curie", entry["text"])
	}
	for _, conn := range all {
		if conn == describer {
			continue
		}
		turn := asObject(t, payloadMap(t, expect(t, conn, eventTurnStarted))["turn"])
		if _, leaked := turn["entry"]; leaked {
			t.Fatalf("Entry leaked to a non-describer: %v", turn)
		}
	}
}
