package hub

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/internal/testutil"
)

// TestRequireActingPlayerRejectsClearedSeat covers the supersession window: a connection that
// already passed requireJoined can lose its seat before the registry mutation, and must not keep
// acting as that Player.
func TestRequireActingPlayerRejectsClearedSeat(t *testing.T) {
	t.Parallel()
	transport := New()
	conn := &wsConn{send: make(chan envelope, 4)}
	conn.seatPlayer("player-1")

	playerID, seated := transport.requireActingPlayer("game-1", conn)
	if !seated || playerID != "player-1" {
		t.Fatalf("requireActingPlayer = (%q, %v), want (player-1, true)", playerID, seated)
	}

	conn.removeSeatedPlayer("player-1")
	if _, stillSeated := transport.requireActingPlayer("game-1", conn); stillSeated {
		t.Fatal("requireActingPlayer after seat clear should fail")
	}
	msg := <-conn.send
	if msg.Type != eventError {
		t.Fatalf("queued type = %q, want error", msg.Type)
	}
	payload, isError := msg.Payload.(errorPayload)
	if !isError || payload.Code != "NOT_JOINED" {
		t.Fatalf("payload = %+v, want NOT_JOINED", msg.Payload)
	}
}

// TestGotItRejectedWhenSeatCleared simulates an old tab whose seat was superseded between the
// join gate and GotIt: the handler re-checks seat ownership and rejects before mutating.
func TestGotItRejectedWhenSeatCleared(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)
	transport := New()
	gameID, players, teamA, teamB := testutil.ReachPlay(t, reg, "Marie Curie", "Ada Lovelace")
	_ = players
	_ = teamA
	_ = teamB
	describer := reg.Get(gameID).DescriberID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	conn := &wsConn{send: make(chan envelope, 4)}
	conn.seatPlayer(describer)
	// Supersession clears the seat on the old connection before GotIt runs.
	conn.removeSeatedPlayer(describer)

	transport.handleGotIt(reg, gameID, conn, json.RawMessage(`{}`))
	msg := <-conn.send
	payload, isError := msg.Payload.(errorPayload)
	if !isError || payload.Code != "NOT_JOINED" {
		t.Fatalf("GotIt after supersession = %+v, want NOT_JOINED", msg.Payload)
	}
	if entry := reg.Get(gameID).CurrentEntry; entry == nil {
		t.Fatal("GotIt must not clear the in-hand Entry after seat loss")
	}
}

func TestGotItRejectedWhenSeatEpochIsStale(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)
	transport := New()
	gameID, players, _, _ := testutil.ReachPlay(t, reg, "Marie Curie", "Ada Lovelace")
	describer := players[0].Player.ID
	token := players[0].Token
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	conn := &wsConn{send: make(chan envelope, 4)}
	conn.seatPlayer(describer)
	conn.setSeatEpoch(describer, 1)

	reclaim, err := reg.Join(gameID, "Mara", token, "")
	if err != nil {
		t.Fatalf("reclaim: %v", err)
	}
	if reclaim.SeatEpoch <= 1 {
		t.Fatalf("reclaim SeatEpoch = %d, want > 1", reclaim.SeatEpoch)
	}

	transport.handleGotIt(reg, gameID, conn, json.RawMessage(`{}`))
	msg := <-conn.send
	payload, isError := msg.Payload.(errorPayload)
	if !isError || payload.Code != "NOT_JOINED" {
		t.Fatalf("GotIt with stale epoch = %+v, want NOT_JOINED", msg.Payload)
	}
	if entry := reg.Get(gameID).CurrentEntry; entry == nil {
		t.Fatal("stale-epoch GotIt must not clear the in-hand Entry")
	}
}
