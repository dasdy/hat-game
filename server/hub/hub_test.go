package hub

import (
	"sync"
	"testing"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
)

func TestHubBroadcastUsesProvidedSeq(t *testing.T) {
	t.Parallel()
	hub := New()
	gameID := "g1"
	conn := &wsConn{send: make(chan envelope, 4)}
	hub.register(gameID, conn)

	hub.broadcast(gameID, 1, eventPlayerJoined, map[string]string{"playerId": "p1"})
	hub.broadcast(gameID, 2, eventPlayerJoined, map[string]string{"playerId": "p2"})

	first := <-conn.send
	second := <-conn.send
	if first.Seq != 1 || second.Seq != 2 {
		t.Fatalf("seq = %d then %d, want 1 then 2", first.Seq, second.Seq)
	}
	if first.Type != eventPlayerJoined || second.Type != eventPlayerJoined {
		t.Fatalf("unexpected event types: %q, %q", first.Type, second.Type)
	}
}

// Out-of-order delivery of mutation-stamped seqs must surface as a gap to clients, not as a
// continuous stream of inverted state. The hub itself stamps whatever seq it is given.
func TestHubBroadcastPreservesCallerSeqOrder(t *testing.T) {
	t.Parallel()
	hub := New()
	gameID := "g1"
	conn := &wsConn{send: make(chan envelope, 4)}
	hub.register(gameID, conn)

	hub.broadcast(gameID, 2, eventPlayerJoined, map[string]string{"playerId": "p2"})
	hub.broadcast(gameID, 1, eventPlayerJoined, map[string]string{"playerId": "p1"})

	first := <-conn.send
	second := <-conn.send
	if first.Seq != 2 || second.Seq != 1 {
		t.Fatalf("seq = %d then %d, want caller order 2 then 1", first.Seq, second.Seq)
	}
}

func TestHubScopedBroadcastPerRecipient(t *testing.T) {
	t.Parallel()
	hub := New()
	gameID := "g1"
	author := &wsConn{playerID: "author", send: make(chan envelope, 2)}
	other := &wsConn{playerID: "other", send: make(chan envelope, 2)}
	hub.register(gameID, author)
	hub.register(gameID, other)

	scopeValue := registry.NewGameScope(domain.StageSubmission, "", domain.PlayFormatTeams, "", nil)
	scope := &scopeValue
	hub.scopedBroadcast(gameID, 1, eventEntrySubmitted, scope, func(view registry.RecipientView) any {
		payload := map[string]any{"playerId": "author", "count": 1}
		if view.RecipientPlayerID == "author" {
			payload["entry"] = registry.EntryWire{ID: "e1", Text: "secret"}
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

func TestClaimSeatDeliversSupersededWhenBufferFull(t *testing.T) {
	t.Parallel()
	hub := New()
	gameID := "g1"
	old := &wsConn{send: make(chan envelope, 1)}
	hub.register(gameID, old)
	hub.mu.Lock()
	hub.claimSeatLocked(gameID, old, "p1", 1)
	hub.mu.Unlock()
	old.enqueue(envelope{Seq: 1, Type: eventPlayerJoined})

	next := &wsConn{send: make(chan envelope, 1)}
	hub.register(gameID, next)
	hub.mu.Lock()
	hub.claimSeatLocked(gameID, next, "p1", 2)
	hub.mu.Unlock()

	msg := <-old.send
	if msg.Type != eventError {
		t.Fatalf("queued type = %q, want terminal error", msg.Type)
	}
	payload, ok := msg.Payload.(errorPayload)
	if !ok || payload.Code != supersededCode {
		t.Fatalf("payload = %+v, want SUPERSEDED", msg.Payload)
	}
}

func TestEvictKickDeliversWhenBufferFull(t *testing.T) {
	t.Parallel()
	hub := New()
	gameID := "g1"
	victim := &wsConn{send: make(chan envelope, 1)}
	hub.register(gameID, victim)
	hub.mu.Lock()
	hub.claimSeatLocked(gameID, victim, "p1", 1)
	hub.mu.Unlock()
	victim.enqueue(envelope{Seq: 1, Type: eventPlayerJoined})

	hub.mu.Lock()
	hub.evictKickedSeatLocked(gameID, "p1")
	hub.mu.Unlock()

	msg := <-victim.send
	payload, ok := msg.Payload.(errorPayload)
	if !ok || payload.Code != kickedCode {
		t.Fatalf("payload = %+v, want KICKED", msg.Payload)
	}
}

func TestGameEndedDeliversWhenBufferFull(t *testing.T) {
	t.Parallel()
	hub := New()
	gameID := "g1"
	conn := &wsConn{send: make(chan envelope, 1)}
	hub.register(gameID, conn)
	conn.enqueue(envelope{Seq: 1, Type: eventPlayerJoined})

	NewBroadcaster(hub).GameEnded(domain.Game{ID: gameID, EventSeq: 1})

	msg := <-conn.send
	if msg.Type != eventGameEnded {
		t.Fatalf("queued type = %q, want gameEnded", msg.Type)
	}
}

func TestEnqueueTerminalDeliversWhenBufferFull(t *testing.T) {
	t.Parallel()
	conn := &wsConn{send: make(chan envelope, 1)}
	conn.enqueue(envelope{Seq: 1, Type: eventPlayerJoined})
	conn.enqueueTerminal(envelope{Seq: 2, Type: eventError, Payload: errorPayload{Code: supersededCode}})

	msg := <-conn.send
	if msg.Type != eventError {
		t.Fatalf("queued type = %q, want terminal error (dropped the ordinary frame)", msg.Type)
	}
	payload, ok := msg.Payload.(errorPayload)
	if !ok || payload.Code != supersededCode {
		t.Fatalf("payload = %+v, want SUPERSEDED", msg.Payload)
	}
}

func TestHubConcurrentRegisterAndBroadcast(t *testing.T) {
	t.Parallel()
	hub := New()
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

	for i := range 8 {
		hub.broadcast(gameID, uint64(i+1), eventPlayerJoined, map[string]string{"playerId": "p1"})
	}

	for _, conn := range conns {
		for range 8 {
			<-conn.send
		}
	}
}
