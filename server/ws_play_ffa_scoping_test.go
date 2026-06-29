package main

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestWSTurnStartedScopesEntryFFAEachDescriber(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 29, 12, 0, 0, 0, time.UTC)
	registry := withClock(now)
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	t.Cleanup(srv.Close)

	gameID, conns, all := reachFFAPlayWS(t, srv, registry)
	clock := newTurnClockAt(registry, now.Add(defaultIntermissionDuration+time.Second))
	clock.OnRoundStarted(hub.RoundStarted)

	seenDescribers := make(map[string]bool)
	for round := 1; round <= 3; round++ {
		describerID := registry.Get(gameID).DescriberID
		if seenDescribers[describerID] {
			t.Fatalf("round %d: Describer %q repeated before all Players described", round, describerID)
		}
		seenDescribers[describerID] = true

		describer := conns[describerID]
		wsPlayFFARoundEntryScoping(t, clock, round, describerID, describer, conns, all)
	}
	if len(seenDescribers) != 3 {
		t.Fatalf("saw %d Describers, want 3", len(seenDescribers))
	}
}

func wsPlayFFARoundEntryScoping(
	t *testing.T, clock *TurnClock, round int, describerID string, describer *websocket.Conn,
	conns map[string]*websocket.Conn, all []*websocket.Conn,
) {
	t.Helper()
	sendCommand(t, describer, "startTurn", struct{}{})
	assertWSTurnStartedEntryScoping(t, describer, all)

	guesserID := firstOtherPlayerID(conns, describerID)
	sendCommand(t, describer, "gotIt", gotItCmd{GuesserID: guesserID})
	assertWSTurnRecapEntryScoping(t, round, describer, all)

	sendCommand(t, describer, "confirmTurnRecap", struct{}{})
	drainAll(t, eventTurnRecapConfirmed, all...)
	wsAdvanceFFARoundBoundary(t, clock, round, all)
}

func firstOtherPlayerID(conns map[string]*websocket.Conn, describerID string) string {
	for id := range conns {
		if id != describerID {
			return id
		}
	}
	return ""
}

func assertWSTurnRecapEntryScoping(t *testing.T, round int, describer *websocket.Conn, all []*websocket.Conn) {
	t.Helper()
	for _, conn := range all {
		recap := payloadMap(t, expect(t, conn, eventTurnRecap))
		if conn == describer {
			if recap["log"] == nil {
				t.Fatalf("round %d: describer turnRecap missing log", round)
			}
		} else if _, leaked := recap["log"]; leaked {
			t.Fatalf("round %d: turnRecap log leaked to non-describer", round)
		}
		turn := asObject(t, recap["turn"])
		if _, leaked := turn["entry"]; leaked {
			t.Fatalf("round %d: turnRecap leaked Entry to non-describer", round)
		}
	}
}

func wsAdvanceFFARoundBoundary(t *testing.T, clock *TurnClock, round int, all []*websocket.Conn) {
	t.Helper()
	if round < 3 {
		assertWSRoundEnded(t, round, drainAll(t, eventRoundEnded, all...))
		clock.sweep()
		assertWSRoundStarted(t, round+1, drainAll(t, eventRoundStarted, all...))
		return
	}
	finished := drainAll(t, eventStageChanged, all...)
	if finished["stage"] != StageFinished.String() {
		t.Fatalf("round %d: expected game finished, got stage %v", round, finished["stage"])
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
