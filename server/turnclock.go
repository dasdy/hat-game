package main

import (
	"context"
	"time"

	"github.com/dasdy/hat-game/server/internal/logging"
	"github.com/dasdy/hat-game/server/registry"
)

// turnClockInterval is how often the turn clock sweeps for lapsed Turn deadlines. It is far
// finer than the reaper's sweep because a Turn ending late is player-visible (the countdown has
// already hit zero on every client), whereas a reaped Game is not. A second of slack past the
// deadline is imperceptible against a 60s Turn.
const turnClockInterval = time.Second

// TurnClock is the server's authority over Play-time progression (ADR 0002): each sweep expires
// any in-progress Turn whose deadline has lapsed (returning the in-hand Entry to the Hat and
// passing the Turn) and auto-advances any Round whose scoreboard intermission has lapsed. The
// clock and tick interval are injectable so tests drive both deterministically without sleeping,
// mirroring Reaper.
type TurnClock struct {
	reg      *registry.Registry
	now      func() time.Time
	interval time.Duration
	// onTurnEnded, if set, is called for each Turn a sweep expires into recap.
	onTurnEnded func(registry.RecapTransition)
	// onRecapConfirmed, if set, is called for each recap auto-confirmed on deadline lapse.
	onRecapConfirmed func(registry.RecapConfirmTransition)
	// onRoundStarted, if set, is called for each Round a sweep auto-advances when its scoreboard
	// intermission lapses. It is the hook the hub uses to broadcast roundStarted (issue 06).
	onRoundStarted func(registry.RoundTransition)
}

// NewTurnClock returns a TurnClock for the given Registry using the wall clock and the default
// sweep interval.
func NewTurnClock(reg *registry.Registry) *TurnClock {
	return &TurnClock{
		reg:      reg,
		now:      time.Now,
		interval: turnClockInterval,
	}
}

// OnTurnEnded registers a callback invoked for each Turn a sweep expires into recap.
func (tc *TurnClock) OnTurnEnded(fn func(registry.RecapTransition)) {
	tc.onTurnEnded = fn
}

// OnRecapConfirmed registers a callback invoked for each recap auto-confirmed on deadline lapse.
func (tc *TurnClock) OnRecapConfirmed(fn func(registry.RecapConfirmTransition)) {
	tc.onRecapConfirmed = fn
}

// OnRoundStarted registers a callback invoked for each Round a sweep auto-advances. Passing nil
// clears it. The clock stays unaware of the transport; the hub wires RoundStarted here.
func (tc *TurnClock) OnRoundStarted(fn func(registry.RoundTransition)) {
	tc.onRoundStarted = fn
}

// Run sweeps on a ticker until ctx is cancelled. It is meant to run in its own goroutine for
// the lifetime of the process.
func (tc *TurnClock) Run(ctx context.Context) {
	ticker := time.NewTicker(tc.interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			tc.sweep()
		}
	}
}

// sweep expires every lapsed Turn and auto-advances every lapsed intermission once, notifying the
// matching callback (if set) for each transition.
func (tc *TurnClock) sweep() {
	now := tc.now()
	for _, transition := range tc.reg.ExpireTurns(now) {
		logging.TurnExpired(transition.GameID, 0, transition.DescriberID)
		if tc.onTurnEnded != nil {
			tc.onTurnEnded(transition)
		}
	}
	for _, transition := range tc.reg.ExpireRecaps(now) {
		if tc.onRecapConfirmed != nil {
			tc.onRecapConfirmed(transition)
		}
	}
	for _, transition := range tc.reg.AdvanceIntermissions(now) {
		round, _ := transition.Payload["round"].(int)
		logging.RoundAutoStarted(transition.GameID, round)
		if tc.onRoundStarted != nil {
			tc.onRoundStarted(transition)
		}
	}
}
