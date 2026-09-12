package hub

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/internal/testutil"
	"github.com/dasdy/hat-game/server/registry"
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

func TestGotItRejectedWhenSeatInvalid(t *testing.T) {
	t.Parallel()
	t.Run("cleared seat", func(t *testing.T) {
		t.Parallel()
		assertGotItRejectedWhenSeatInvalid(t, clearGotItSeat)
	})
	t.Run("stale epoch", func(t *testing.T) {
		t.Parallel()
		assertGotItRejectedWhenSeatInvalid(t, staleGotItSeatEpoch)
	})
}

func clearGotItSeat(t *testing.T, _ *registry.Registry, _, describer, _ string, conn *wsConn) {
	t.Helper()
	conn.removeSeatedPlayer(describer)
}

func staleGotItSeatEpoch(t *testing.T, reg *registry.Registry, gameID, describer, token string, conn *wsConn) {
	t.Helper()
	conn.setSeatEpoch(describer, 1)
	reclaim, err := reg.Join(gameID, "Mara", token, "")
	if err != nil {
		t.Fatalf("reclaim: %v", err)
	}
	if reclaim.SeatEpoch <= 1 {
		t.Fatalf("reclaim SeatEpoch = %d, want > 1", reclaim.SeatEpoch)
	}
}

func assertGotItRejectedWhenSeatInvalid(
	t *testing.T,
	invalidate func(t *testing.T, reg *registry.Registry, gameID, describer, token string, conn *wsConn),
) {
	t.Helper()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)
	transport := New()
	gameID, players, _, _ := testutil.ReachPlay(t, reg, "Marie Curie", "Ada Lovelace")
	describer := reg.Get(gameID).DescriberID
	token := ""
	for _, seated := range players {
		if seated.Player.ID == describer {
			token = seated.Token
			break
		}
	}
	if token == "" {
		t.Fatal("expected describer rejoin token")
	}
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	conn := &wsConn{send: make(chan envelope, 4)}
	conn.seatPlayer(describer)
	invalidate(t, reg, gameID, describer, token, conn)

	transport.handleGotIt(reg, gameID, conn, json.RawMessage(`{}`))
	msg := <-conn.send
	payload, isError := msg.Payload.(errorPayload)
	if !isError || payload.Code != "NOT_JOINED" {
		t.Fatalf("GotIt = %+v, want NOT_JOINED", msg.Payload)
	}
	if entry := reg.Get(gameID).CurrentEntry; entry == nil {
		t.Fatal("GotIt must not clear the in-hand Entry")
	}
}
