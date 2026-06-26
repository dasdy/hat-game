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

	hub.TurnEnded(turnTransition{
		GameID:  gameID,
		Payload: map[string]any{"reason": turnEndTimeout},
	})

	msg := <-conn.send
	if msg.Type != eventTurnEnded {
		t.Fatalf("event type = %q, want %q", msg.Type, eventTurnEnded)
	}
	payload := payloadMap(t, msg)
	if payload["reason"] != turnEndTimeout {
		t.Fatalf("payload reason = %v, want %q", payload["reason"], turnEndTimeout)
	}
	if _, leaked := payload["entry"]; leaked {
		t.Fatal("turnEnded must not carry Entry text")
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
