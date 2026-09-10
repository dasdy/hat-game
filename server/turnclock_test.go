package main

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/internal/testutil"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
)

// newTurnClockAt returns a turn clock whose clock is pinned to now.
func newTurnClockAt(r *registry.Registry, now time.Time) *TurnClock {
	clock := NewTurnClock(r)
	clock.now = func() time.Time { return now }
	return clock
}

//nolint:paralleltest // captures the package logger; parallel runs race on the global
func TestTurnClockEndsLapsedTurnAndNotifies(t *testing.T) {
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)
	gameID, players, _, _ := testutil.ReachPlay(t, reg, "Marie Curie")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	var ended []registry.RecapTransition
	buf, restore := testutil.LogBuffer(t)
	defer restore()
	clock := newTurnClockAt(reg, now.Add(domain.DefaultTurnDuration+time.Second))
	clock.OnTurnEnded(func(transition registry.RecapTransition) { ended = append(ended, transition) })

	// Sweeping past the deadline enters recap once and fires the callback the hub wires to.
	clock.sweep()
	if !strings.Contains(buf.String(), "turn expired") {
		t.Fatalf("turn clock log = %q, want turn expired", buf.String())
	}
	if len(ended) != 1 || ended[0].GameID != gameID {
		t.Fatalf("turn clock fired %v, want one transition for %q", ended, gameID)
	}
	if reg.Get(gameID).Phase != domain.PhaseRecap {
		t.Fatalf("Turn not in recap after the clock swept past the deadline")
	}
	// A second sweep finds nothing to do — the Turn already ended.
	ended = nil
	clock.sweep()
	if len(ended) != 0 {
		t.Fatalf("turn clock repeated a settled transition: %v", ended)
	}
}

func TestTurnClockLeavesLiveTurnAlone(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)
	gameID, players, _, _ := testutil.ReachPlay(t, reg, "Marie Curie")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	// Within the window the clock leaves the Turn running.
	clock := newTurnClockAt(reg, now.Add(domain.DefaultTurnDuration))
	clock.sweep()
	if !reg.Get(gameID).InTurnProgress() {
		t.Fatalf("turn clock ended a Turn before its deadline")
	}
}

func TestTurnClockRunStopsOnCancel(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	clock := NewTurnClock(reg)
	clock.interval = time.Millisecond

	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		clock.Run(ctx)
		close(done)
	}()

	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("turn clock did not stop after context cancel")
	}
}

//nolint:paralleltest // captures the package logger; parallel runs race on the global
func TestTurnClockAutoAdvancesLapsedIntermission(t *testing.T) {
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)
	//nolint:dogsled // only the game id is needed here
	gameID, _, _, _ := testutil.ReachPlay(t, reg, "Marie Curie", "Rubber duck")

	// End Round 1 via the timeout path, leaving the Game in a scoreboard intermission (issue 75,
	// ADR 0016: a mid-Turn Hat exhaustion carries over instead of opening an intermission).
	res := testutil.ReachRoundIntermission(t, reg, gameID, "", now)
	if res.Boundary != domain.GotItRoundEnded {
		t.Fatalf("Round 1 boundary = %q, want roundEnded", res.Boundary)
	}

	var started []registry.RoundTransition
	buf, restore := testutil.LogBuffer(t)
	defer restore()
	clock := newTurnClockAt(reg, now.Add(domain.DefaultIntermissionDuration+time.Second))
	clock.OnRoundStarted(func(transition registry.RoundTransition) { started = append(started, transition) })

	// Sweeping past the intermission deadline starts Round 2 once and fires the callback.
	clock.sweep()
	if !strings.Contains(buf.String(), "round auto-started") {
		t.Fatalf("intermission log = %q, want round auto-started", buf.String())
	}
	if len(started) != 1 || started[0].GameID != gameID {
		t.Fatalf("turn clock fired %v, want one round transition for %q", started, gameID)
	}
	if reg.Get(gameID).Round != 2 {
		t.Fatalf("round after auto-advance = %d, want 2", reg.Get(gameID).Round)
	}
	// A second sweep finds nothing — the intermission already cleared.
	started = nil
	clock.sweep()
	if len(started) != 0 {
		t.Fatalf("turn clock repeated a settled intermission: %v", started)
	}
}
