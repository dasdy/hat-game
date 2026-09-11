package main

import (
	"testing"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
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
	scope     *registry.GameScope
	build     func(registry.RecipientView) any
}

func (f *fakeEventTransport) broadcast(gameID, eventType string, payload any) {
	f.broadcasts = append(f.broadcasts, fakeBroadcast{gameID, eventType, payload})
}

func (f *fakeEventTransport) scopedBroadcast(
	gameID, eventType string, scope *registry.GameScope, build func(registry.RecipientView) any,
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

	b.RoundStarted(registry.RoundTransition{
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

	b.PenaltyScored(gameID, describerID, registry.GotItResult{
		Boundary:  domain.GotItContinue,
		Scores:    map[string]int{"team-a": 0},
		HatSize:   2,
		Turn:      registry.TurnWire{Phase: "inProgress", TeamID: "team-a", DescriberID: describerID},
		NextEntry: &registry.EntryWire{ID: "e2", Text: "secret"},
	}, registry.NewGameScope(
		domain.StagePlay, describerID, domain.PlayFormatTeams, "team-a",
		map[string]string{describerID: "team-a"},
	))

	describerMsg := payloadMap(t, <-describer.send)
	watcherMsg := payloadMap(t, <-watcher.send)
	if describerMsg["scores"] == nil {
		t.Fatal("entryPenalized missing scores")
	}
	dTurn, isTurn := describerMsg["turn"].(registry.TurnWire)
	if !isTurn {
		t.Fatalf("describer turn = %T, want turnWire", describerMsg["turn"])
	}
	if dTurn.Entry == nil {
		t.Fatal("describer entryPenalized missing Entry")
	}
	wTurn, isTurn := watcherMsg["turn"].(registry.TurnWire)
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

	b.TurnRecap(registry.RecapTransition{
		GameID:      gameID,
		DescriberID: "d1",
		Payload:     map[string]any{"reason": domain.RecapReasonTimeout},
	})

	msg := <-conn.send
	if msg.Type != eventTurnRecap {
		t.Fatalf("event type = %q, want %q", msg.Type, eventTurnRecap)
	}
	payload := payloadMap(t, msg)
	if payload["reason"] != domain.RecapReasonTimeout {
		t.Fatalf("payload reason = %v, want %q", payload["reason"], domain.RecapReasonTimeout)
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

	b.GotItScored(gameID, describerID, registry.GotItResult{
		Boundary:  domain.GotItContinue,
		Scores:    map[string]int{"team-a": 1},
		HatSize:   2,
		Turn:      registry.TurnWire{Phase: "inProgress", TeamID: "team-a", DescriberID: describerID},
		NextEntry: &registry.EntryWire{ID: "e2", Text: "secret"},
	}, registry.NewGameScope(
		domain.StagePlay, describerID, domain.PlayFormatTeams, "team-a",
		map[string]string{describerID: "team-a"},
	))

	describerMsg := payloadMap(t, <-describer.send)
	watcherMsg := payloadMap(t, <-watcher.send)
	if describerMsg["scores"] == nil {
		t.Fatal("entryGuessed missing scores")
	}
	dTurn, isTurn := describerMsg["turn"].(registry.TurnWire)
	if !isTurn {
		t.Fatalf("describer turn = %T, want turnWire", describerMsg["turn"])
	}
	if dTurn.Entry == nil {
		t.Fatal("describer entryGuessed missing Entry")
	}
	wTurn, isTurn := watcherMsg["turn"].(registry.TurnWire)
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

	b.GotItScored(gameID, "d1", registry.GotItResult{
		Boundary: domain.GotItTurnEnded,
		Scores:   map[string]int{"team-a": 0},
		HatSize:  1,
		Turn:     registry.TurnWire{Phase: "awaitingStart", TeamID: "team-b", DescriberID: "d2"},
	}, registry.GameScope{})

	msg := <-conn.send
	if msg.Type != eventTurnEnded {
		t.Fatalf("event type = %q, want %q", msg.Type, eventTurnEnded)
	}
	payload := payloadMap(t, msg)
	if payload["reason"] != domain.TurnEndHatExhausted {
		t.Fatalf("payload reason = %v, want %q", payload["reason"], domain.TurnEndHatExhausted)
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

	b.GotItScored(gameID, "d1", registry.GotItResult{
		Boundary:             domain.GotItRoundEnded,
		Scores:               map[string]int{"team-a": 2},
		Round:                1,
		RoundScores:          []map[string]int{{"team-a": 2}},
		IntermissionDeadline: 1_700_000_000_000,
	}, registry.GameScope{})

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

	b.GotItScored(gameID, "d1", registry.GotItResult{
		Boundary: domain.GotItFinished,
		Scores:   map[string]int{"team-a": 6},
		Scoreboard: &registry.ScoreboardWire{
			Cumulative: map[string]int{"team-a": 6},
			PerRound:   []map[string]int{{"team-a": 2}, {"team-a": 2}, {"team-a": 2}},
			Winners:    []string{"team-a"},
		},
	}, registry.GameScope{})

	msg := <-conn.send
	if msg.Type != eventStageChanged {
		t.Fatalf("event type = %q, want %q", msg.Type, eventStageChanged)
	}
	payload := payloadMap(t, msg)
	if payload["stage"] != domain.StageFinished.String() {
		t.Fatalf("stage = %v, want finished", payload["stage"])
	}
	if payload["scoreboard"] == nil {
		t.Fatal("finished stageChanged missing scoreboard")
	}
}

func TestBroadcasterGameEnded(t *testing.T) {
	t.Parallel()
	b, transport := newTestBroadcaster()

	b.GameEnded(domain.Game{ID: "g1"})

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

	b.RecapConfirmed(registry.RecapConfirmTransition{
		GameID: "g1",
		Result: registry.ConfirmRecapResult{
			Boundary:             domain.GotItRoundEnded,
			Round:                1,
			Scores:               map[string]int{"team-a": 2},
			RoundScores:          []map[string]int{{"team-a": 2}},
			IntermissionDeadline: 1_700_000_000_000,
		},
		Payload: map[string]any{"turn": registry.TurnWire{Phase: "recap"}},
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
