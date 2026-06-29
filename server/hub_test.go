package main

import (
	"sync"
	"testing"
)

func TestHubBroadcastIncrementsSeq(t *testing.T) {
	t.Parallel()
	hub := NewHub()
	gameID := "g1"
	conn := &wsConn{send: make(chan envelope, 4)}
	hub.register(gameID, conn)

	hub.broadcast(gameID, eventPlayerJoined, map[string]string{"playerId": "p1"})
	hub.broadcast(gameID, eventPlayerJoined, map[string]string{"playerId": "p2"})

	first := <-conn.send
	second := <-conn.send
	if first.Seq != 1 || second.Seq != 2 {
		t.Fatalf("seq = %d then %d, want 1 then 2", first.Seq, second.Seq)
	}
	if first.Type != eventPlayerJoined || second.Type != eventPlayerJoined {
		t.Fatalf("unexpected event types: %q, %q", first.Type, second.Type)
	}
}

func TestHubScopedBroadcastPerRecipient(t *testing.T) {
	t.Parallel()
	hub := NewHub()
	gameID := "g1"
	author := &wsConn{playerID: "author", send: make(chan envelope, 2)}
	other := &wsConn{playerID: "other", send: make(chan envelope, 2)}
	hub.register(gameID, author)
	hub.register(gameID, other)

	scope := &gameScope{stage: StageSubmission}
	hub.scopedBroadcast(gameID, eventEntrySubmitted, scope, func(view RecipientView) any {
		payload := map[string]any{"playerId": "author", "count": 1}
		if view.RecipientPlayerID == "author" {
			payload["entry"] = entryWire{ID: "e1", Text: "secret"}
		}
		return payload
	})

	authorMsg := payloadMap(t, <-author.send)
	otherMsg := payloadMap(t, <-other.send)
	if authorMsg["entry"] == nil {
		t.Fatal("author should receive entry in scoped broadcast")
	}
	if _, leaked := otherMsg["entry"]; leaked {
		t.Fatalf("non-author should not receive entry, got %+v", otherMsg)
	}
}

func TestEnqueueDropsWhenBufferFull(t *testing.T) {
	t.Parallel()
	conn := &wsConn{send: make(chan envelope, 1)}
	conn.enqueue(envelope{Seq: 1})
	conn.enqueue(envelope{Seq: 2})

	msg, ok := <-conn.send
	if !ok || msg.Seq != 1 {
		t.Fatalf("first enqueue = (%v, %v), want (seq 1, ok true)", msg, ok)
	}
	if _, ok = <-conn.send; ok {
		t.Fatal("channel should be closed after overflow")
	}
}

func TestHubTurnEndedBroadcast(t *testing.T) {
	t.Parallel()
	hub := NewHub()
	gameID := "g1"
	conn := &wsConn{send: make(chan envelope, 2)}
	hub.register(gameID, conn)

	hub.TurnRecap(recapTransition{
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
		t.Fatal("turnEnded must not carry Entry text")
	}
}

func TestHubGotItScoredContinue(t *testing.T) {
	t.Parallel()
	gameID := "g1"
	describerID := "d1"
	hub := NewHub()
	describer := &wsConn{playerID: describerID, send: make(chan envelope, 2)}
	watcher := &wsConn{playerID: "w1", send: make(chan envelope, 2)}
	hub.register(gameID, describer)
	hub.register(gameID, watcher)

	hub.GotItScored(gameID, describerID, gotItResult{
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

func TestHubGotItScoredTurnEnded(t *testing.T) {
	t.Parallel()
	gameID := "g1"
	hub := NewHub()
	conn := &wsConn{send: make(chan envelope, 2)}
	hub.register(gameID, conn)

	hub.GotItScored(gameID, "d1", gotItResult{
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

func TestHubGotItScoredRoundEnded(t *testing.T) {
	t.Parallel()
	gameID := "g1"
	hub := NewHub()
	conn := &wsConn{send: make(chan envelope, 2)}
	hub.register(gameID, conn)

	hub.GotItScored(gameID, "d1", gotItResult{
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

func TestHubGotItScoredFinished(t *testing.T) {
	t.Parallel()
	gameID := "g1"
	hub := NewHub()
	conn := &wsConn{send: make(chan envelope, 2)}
	hub.register(gameID, conn)

	hub.GotItScored(gameID, "d1", gotItResult{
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

func TestHubConcurrentRegisterAndBroadcast(t *testing.T) {
	t.Parallel()
	hub := NewHub()
	gameID := "g1"
	const clients = 32

	var registerWait sync.WaitGroup
	conns := make([]*wsConn, clients)
	for i := range conns {
		conns[i] = &wsConn{send: make(chan envelope, clients+4)}
	}

	registerWait.Add(clients)
	for i := range conns {
		go func(c *wsConn) {
			defer registerWait.Done()
			hub.register(gameID, c)
		}(conns[i])
	}
	registerWait.Wait()

	for range 8 {
		hub.broadcast(gameID, eventPlayerJoined, map[string]string{"playerId": "p1"})
	}

	for _, conn := range conns {
		for range 8 {
			<-conn.send
		}
	}
}
