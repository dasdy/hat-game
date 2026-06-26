package main

import (
	"context"
	"time"
)

// turnClockInterval is how often the turn clock sweeps for lapsed Turn deadlines. It is far
// finer than the reaper's sweep because a Turn ending late is player-visible (the countdown has
// already hit zero on every client), whereas a reaped Game is not. A second of slack past the
// deadline is imperceptible against a 60s Turn.
const turnClockInterval = time.Second

// TurnClock is the server's authority over the Turn timer (ADR 0002): it periodically expires
// any in-progress Turn whose deadline has lapsed, returning the in-hand Entry to the Hat and
// passing the Turn to the next Team. The clock and tick interval are injectable so tests drive
// expiry deterministically without sleeping, mirroring Reaper.
type TurnClock struct {
	registry *Registry
	now      func() time.Time
	interval time.Duration
	// onTurnEnded, if set, is called for each Turn a sweep expires. It is the hook the hub uses
	// to broadcast turnEnded to connected clients.
	onTurnEnded func(turnTransition)
}

// NewTurnClock returns a TurnClock for the given Registry using the wall clock and the default
// sweep interval.
func NewTurnClock(registry *Registry) *TurnClock {
	return &TurnClock{
		registry: registry,
		now:      time.Now,
		interval: turnClockInterval,
	}
}

// OnTurnEnded registers a callback invoked for each Turn a sweep expires. Passing nil clears it.
// The clock stays unaware of the transport; the hub wires TurnEnded here.
func (tc *TurnClock) OnTurnEnded(fn func(turnTransition)) {
	tc.onTurnEnded = fn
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

// sweep expires every lapsed Turn once and notifies onTurnEnded (if set) for each.
func (tc *TurnClock) sweep() {
	for _, transition := range tc.registry.ExpireTurns(tc.now()) {
		if tc.onTurnEnded != nil {
			tc.onTurnEnded(transition)
		}
	}
}
