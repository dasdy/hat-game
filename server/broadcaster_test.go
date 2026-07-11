package main

import (
	"testing"
)

// fakeEventTransport records fan-out calls without a live WebSocket (issue 88).
type fakeEventTransport struct {
	broadcasts       []fakeBroadcast
	scopedBroadcasts []fakeScopedBroadcast
	closedGames      []string
}

type fakeBroadcast struct {
	gameID    string
	eventType string
	payload   any
}

type fakeScopedBroadcast struct {
	gameID    string
	eventType string
	scope     *gameScope
	build     func(RecipientView) any
}

func (f *fakeEventTransport) broadcast(gameID, eventType string, payload any) {
	f.broadcasts = append(f.broadcasts, fakeBroadcast{gameID, eventType, payload})
}

func (f *fakeEventTransport) scopedBroadcast(
	gameID, eventType string, scope *gameScope, build func(RecipientView) any,
) {
	f.scopedBroadcasts = append(f.scopedBroadcasts, fakeScopedBroadcast{gameID, eventType, scope, build})
}

func (f *fakeEventTransport) closeGameConnections(gameID string) {
	f.closedGames = append(f.closedGames, gameID)
}

func newTestBroadcaster() (*Broadcaster, *fakeEventTransport) {
	transport := &fakeEventTransport{}
	return NewBroadcaster(transport), transport
}

func TestBroadcasterRoundStarted(t *testing.T) {
	t.Parallel()
	b, transport := newTestBroadcaster()

	b.RoundStarted(roundTransition{
		GameID:  "g1",
		Payload: map[string]any{"round": 2, "scores": map[string]int{"team-a": 1}},
	})

	if len(transport.broadcasts) != 1 {
		t.Fatalf("broadcasts = %d, want 1", len(transport.broadcasts))
	}
	msg := transport.broadcasts[0]
	if msg.gameID != "g1" || msg.eventType != eventRoundStarted {
		t.Fatalf("broadcast = %+v, want g1 roundStarted", msg)
	}
	payload, ok := msg.payload.(map[string]any)
	if !ok || payload["round"] == nil {
		t.Fatalf("payload = %+v, want round field", msg.payload)
	}
}

func TestBroadcasterPenaltyScoredContinue(t *testing.T) {
	t.Parallel()
	gameID := "g1"
	describerID := "d1"
	hub := NewHub()
	describer := &wsConn{playerID: describerID, send: make(chan envelope, 2)}
	watcher := &wsConn{playerID: "w1", send: make(chan envelope, 2)}
	hub.register(gameID, describer)
	hub.register(gameID, watcher)
	b := NewBroadcaster(hub)

	b.PenaltyScored(gameID, describerID, gotItResult{
		Boundary:  gotItContinue,
		Scores:    map[string]int{"team-a": 0},
		HatSize:   2,
		Turn:      turnWire{Phase: "inProgress", TeamID: "team-a", DescriberID: describerID},
		NextEntry: &entryWire{ID: "e2", Text: "secret"},
	}, gameScope{
		stage: StagePlay, describerID: describerID, playFormat: PlayFormatTeams,
		activeUnitID: "team-a", playerTeams: map[string]string{describerID: "team-a"},
	})

	describerMsg := payloadMap(t, <-describer.send)
	watcherMsg := payloadMap(t, <-watcher.send)
	if describerMsg["scores"] == nil {
		t.Fatal("entryPenalized missing scores")
	}
	dTurn, isTurn := describerMsg["turn"].(turnWire)
	if !isTurn {
		t.Fatalf("describer turn = %T, want turnWire", describerMsg["turn"])
	}
	if dTurn.Entry == nil {
		t.Fatal("describer entryPenalized missing Entry")
	}
	wTurn, isTurn := watcherMsg["turn"].(turnWire)
	if !isTurn {
		t.Fatalf("watcher turn = %T, want turnWire", watcherMsg["turn"])
	}
	if wTurn.Entry != nil {
		t.Fatalf("Entry leaked to watcher: %+v", wTurn)
	}
}

func TestBroadcasterTurnRecap(t *testing.T) {
	t.Parallel()
	hub := NewHub()
	gameID := "g1"
	conn := &wsConn{send: make(chan envelope, 2)}
	hub.register(gameID, conn)
	b := NewBroadcaster(hub)

	b.TurnRecap(recapTransition{
		GameID:      gameID,
		DescriberID: "d1",
		Payload:     map[string]any{"reason": recapReasonTimeout},
	})

	msg := <-conn.send
	if msg.Type != eventTurnRecap {
		t.Fatalf("event type = %q, want %q", msg.Type, eventTurnRecap)
	}
	payload := payloadMap(t, msg)
	if payload["reason"] != recapReasonTimeout {
		t.Fatalf("payload reason = %v, want %q", payload["reason"], recapReasonTimeout)
	}
	if _, leaked := payload["entry"]; leaked {
		t.Fatal("turnRecap must not carry Entry text")
	}
}

func TestBroadcasterGotItScoredContinue(t *testing.T) {
	t.Parallel()
	gameID := "g1"
	describerID := "d1"
	hub := NewHub()
	describer := &wsConn{playerID: describerID, send: make(chan envelope, 2)}
	watcher := &wsConn{playerID: "w1", send: make(chan envelope, 2)}
	hub.register(gameID, describer)
	hub.register(gameID, watcher)
	b := NewBroadcaster(hub)

	b.GotItScored(gameID, describerID, gotItResult{
		Boundary:  gotItContinue,
		Scores:    map[string]int{"team-a": 1},
		HatSize:   2,
		Turn:      turnWire{Phase: "inProgress", TeamID: "team-a", DescriberID: describerID},
		NextEntry: &entryWire{ID: "e2", Text: "secret"},
	}, gameScope{
		stage: StagePlay, describerID: describerID, playFormat: PlayFormatTeams,
		activeUnitID: "team-a", playerTeams: map[string]string{describerID: "team-a"},
	})

	describerMsg := payloadMap(t, <-describer.send)
	watcherMsg := payloadMap(t, <-watcher.send)
	if describerMsg["scores"] == nil {
		t.Fatal("entryGuessed missing scores")
	}
	dTurn, isTurn := describerMsg["turn"].(turnWire)
	if !isTurn {
		t.Fatalf("describer turn = %T, want turnWire", describerMsg["turn"])
	}
	if dTurn.Entry == nil {
		t.Fatal("describer entryGuessed missing Entry")
	}
	wTurn, isTurn := watcherMsg["turn"].(turnWire)
	if !isTurn {
		t.Fatalf("watcher turn = %T, want turnWire", watcherMsg["turn"])
	}
	if wTurn.Entry != nil {
		t.Fatalf("Entry leaked to watcher: %+v", wTurn)
	}
}

func TestBroadcasterGotItScoredTurnEnded(t *testing.T) {
	t.Parallel()
	gameID := "g1"
	hub := NewHub()
	conn := &wsConn{send: make(chan envelope, 2)}
	hub.register(gameID, conn)
	b := NewBroadcaster(hub)

	b.GotItScored(gameID, "d1", gotItResult{
		Boundary: gotItTurnEnded,
		Scores:   map[string]int{"team-a": 0},
		HatSize:  1,
		Turn:     turnWire{Phase: "awaitingStart", TeamID: "team-b", DescriberID: "d2"},
	}, gameScope{})

	msg := <-conn.send
	if msg.Type != eventTurnEnded {
		t.Fatalf("event type = %q, want %q", msg.Type, eventTurnEnded)
	}
	payload := payloadMap(t, msg)
	if payload["reason"] != turnEndHatExhausted {
		t.Fatalf("payload reason = %v, want %q", payload["reason"], turnEndHatExhausted)
	}
	if _, leaked := payload["entry"]; leaked {
		t.Fatal("turnEnded must not carry Entry text")
	}
}

func TestBroadcasterGotItScoredRoundEnded(t *testing.T) {
	t.Parallel()
	gameID := "g1"
	hub := NewHub()
	conn := &wsConn{send: make(chan envelope, 2)}
	hub.register(gameID, conn)
	b := NewBroadcaster(hub)

	b.GotItScored(gameID, "d1", gotItResult{
		Boundary:             gotItRoundEnded,
		Scores:               map[string]int{"team-a": 2},
		Round:                1,
		RoundScores:          []map[string]int{{"team-a": 2}},
		IntermissionDeadline: 1_700_000_000_000,
	}, gameScope{})

	msg := <-conn.send
	if msg.Type != eventRoundEnded {
		t.Fatalf("event type = %q, want %q", msg.Type, eventRoundEnded)
	}
	payload := payloadMap(t, msg)
	switch round := payload["round"].(type) {
	case float64:
		if int(round) != 1 {
			t.Fatalf("round = %v, want 1", payload["round"])
		}
	case int:
		if round != 1 {
			t.Fatalf("round = %v, want 1", payload["round"])
		}
	default:
		t.Fatalf("round = %T(%v), want 1", payload["round"], payload["round"])
	}
	if deadline, isInt64 := payload["intermissionDeadline"].(int64); !isInt64 || deadline == 0 {
		t.Fatalf("intermissionDeadline = %v, want non-zero int64", payload["intermissionDeadline"])
	}
	if _, leaked := payload["entry"]; leaked {
		t.Fatal("roundEnded must not carry Entry text")
	}
}

func TestBroadcasterGotItScoredFinished(t *testing.T) {
	t.Parallel()
	gameID := "g1"
	hub := NewHub()
	conn := &wsConn{send: make(chan envelope, 2)}
	hub.register(gameID, conn)
	b := NewBroadcaster(hub)

	b.GotItScored(gameID, "d1", gotItResult{
		Boundary: gotItFinished,
		Scores:   map[string]int{"team-a": 6},
		Scoreboard: &scoreboardWire{
			Cumulative: map[string]int{"team-a": 6},
			PerRound:   []map[string]int{{"team-a": 2}, {"team-a": 2}, {"team-a": 2}},
			Winners:    []string{"team-a"},
		},
	}, gameScope{})

	msg := <-conn.send
	if msg.Type != eventStageChanged {
		t.Fatalf("event type = %q, want %q", msg.Type, eventStageChanged)
	}
	payload := payloadMap(t, msg)
	if payload["stage"] != StageFinished.String() {
		t.Fatalf("stage = %v, want finished", payload["stage"])
	}
	if payload["scoreboard"] == nil {
		t.Fatal("finished stageChanged missing scoreboard")
	}
}

func TestBroadcasterGameEnded(t *testing.T) {
	t.Parallel()
	b, transport := newTestBroadcaster()

	b.GameEnded(Game{ID: "g1"})

	if len(transport.broadcasts) != 1 {
		t.Fatalf("broadcasts = %d, want 1", len(transport.broadcasts))
	}
	if transport.broadcasts[0].eventType != eventGameEnded {
		t.Fatalf("event type = %q, want %q", transport.broadcasts[0].eventType, eventGameEnded)
	}
	if len(transport.closedGames) != 1 || transport.closedGames[0] != "g1" {
		t.Fatalf("closedGames = %v, want [g1]", transport.closedGames)
	}
}

func TestBroadcasterRecapConfirmedRoundEnded(t *testing.T) {
	t.Parallel()
	b, transport := newTestBroadcaster()

	b.RecapConfirmed(recapConfirmTransition{
		GameID: "g1",
		Result: confirmRecapResult{
			Boundary:             gotItRoundEnded,
			Round:                1,
			Scores:               map[string]int{"team-a": 2},
			RoundScores:          []map[string]int{{"team-a": 2}},
			IntermissionDeadline: 1_700_000_000_000,
		},
		Payload: map[string]any{"turn": turnWire{Phase: "recap"}},
	})

	if len(transport.broadcasts) != 2 {
		t.Fatalf("broadcasts = %d, want 2", len(transport.broadcasts))
	}
	if transport.broadcasts[0].eventType != eventTurnRecapConfirmed {
		t.Fatalf("first event = %q, want turnRecapConfirmed", transport.broadcasts[0].eventType)
	}
	if transport.broadcasts[1].eventType != eventRoundEnded {
		t.Fatalf("second event = %q, want roundEnded", transport.broadcasts[1].eventType)
	}
}
