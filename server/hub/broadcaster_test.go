package hub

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
	seq       uint64
	eventType string
	payload   any
}

type fakeScopedBroadcast struct {
	gameID    string
	seq       uint64
	eventType string
	scope     *registry.GameScope
	build     func(registry.RecipientView) any
}

func (f *fakeEventTransport) broadcast(gameID string, seq uint64, eventType string, payload any) {
	f.broadcasts = append(f.broadcasts, fakeBroadcast{gameID, seq, eventType, payload})
}

func (f *fakeEventTransport) scopedBroadcast(
	gameID string, seq uint64, eventType string, scope *registry.GameScope, build func(registry.RecipientView) any,
) {
	f.scopedBroadcasts = append(f.scopedBroadcasts, fakeScopedBroadcast{gameID, seq, eventType, scope, build})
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
		Payload: registry.RoundStartedWire{Round: 2, Scores: map[string]int{"team-a": 1}},
	})

	if len(transport.broadcasts) != 1 {
		t.Fatalf("broadcasts = %d, want 1", len(transport.broadcasts))
	}
	msg := transport.broadcasts[0]
	if msg.gameID != "g1" || msg.eventType != eventRoundStarted {
		t.Fatalf("broadcast = %+v, want g1 roundStarted", msg)
	}
	payload, ok := msg.payload.(registry.RoundStartedWire)
	if !ok || payload.Round != 2 {
		t.Fatalf("payload = %+v, want RoundStartedWire round 2", msg.payload)
	}
}

func TestBroadcasterPenaltyScoredContinue(t *testing.T) {
	t.Parallel()
	gameID := "g1"
	describerID := "d1"
	hub := New()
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

	describerMsg := turnEventOf(t, <-describer.send)
	watcherMsg := turnEventOf(t, <-watcher.send)
	if describerMsg.Scores == nil {
		t.Fatal("entryPenalized missing scores")
	}
	dTurn := describerMsg.Turn
	if dTurn.Entry == nil {
		t.Fatal("describer entryPenalized missing Entry")
	}
	wTurn := watcherMsg.Turn
	if wTurn.Entry != nil {
		t.Fatalf("Entry leaked to watcher: %+v", wTurn)
	}
}

func TestBroadcasterTurnRecap(t *testing.T) {
	t.Parallel()
	hub := New()
	gameID := "g1"
	conn := &wsConn{send: make(chan envelope, 2)}
	hub.register(gameID, conn)
	b := NewBroadcaster(hub)

	b.TurnRecap(registry.RecapTransition{
		GameID:      gameID,
		DescriberID: "d1",
		Payload:     registry.TurnRecapWire{Reason: domain.RecapReasonTimeout},
	})

	msg := <-conn.send
	if msg.Type != eventTurnRecap {
		t.Fatalf("event type = %q, want %q", msg.Type, eventTurnRecap)
	}
	payload := wireEnvelopePayload(t, msg)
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
	hub := New()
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

	describerMsg := turnEventOf(t, <-describer.send)
	watcherMsg := turnEventOf(t, <-watcher.send)
	if describerMsg.Scores == nil {
		t.Fatal("entryGuessed missing scores")
	}
	dTurn := describerMsg.Turn
	if dTurn.Entry == nil {
		t.Fatal("describer entryGuessed missing Entry")
	}
	wTurn := watcherMsg.Turn
	if wTurn.Entry != nil {
		t.Fatalf("Entry leaked to watcher: %+v", wTurn)
	}
}

func TestBroadcasterGotItScoredTurnEnded(t *testing.T) {
	t.Parallel()
	gameID := "g1"
	hub := New()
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
	payload := wireEnvelopePayload(t, msg)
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
	hub := New()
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
	payload := wireEnvelopePayload(t, msg)
	// JSON numbers decode as float64, which is what the client sees too.
	if round, ok := payload["round"].(float64); !ok || round != 1 {
		t.Fatalf("round = %v, want 1", payload["round"])
	}
	if deadline, ok := payload["intermissionDeadline"].(float64); !ok || deadline == 0 {
		t.Fatalf("intermissionDeadline = %v, want non-zero", payload["intermissionDeadline"])
	}
	if _, leaked := payload["entry"]; leaked {
		t.Fatal("roundEnded must not carry Entry text")
	}
}

func TestBroadcasterGotItScoredFinished(t *testing.T) {
	t.Parallel()
	gameID := "g1"
	hub := New()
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
	payload := wireEnvelopePayload(t, msg)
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

func TestBroadcasterGameEndedFinishedClosesWithoutEvent(t *testing.T) {
	t.Parallel()
	b, transport := newTestBroadcaster()

	b.GameEnded(domain.Game{ID: "g1", Stage: domain.StageFinished})

	if len(transport.broadcasts) != 0 {
		t.Fatalf("finished reap broadcasts = %+v, want none", transport.broadcasts)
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
		Payload: registry.RecapConfirmedWire{Turn: registry.TurnWire{Phase: "recap"}},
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
