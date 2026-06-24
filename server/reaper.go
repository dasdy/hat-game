package main

import (
	"context"
	"time"
)

// These windows are load-bearing, not nice-to-have: memory is the only resource a
// transient, in-memory game can leak (ADR 0001), so the reaper is the sole backstop.
const (
	// preplayTTL is how long a Game has to reach Play (covers Configuration + Submission)
	// before it is reaped.
	preplayTTL = 15 * time.Minute
	// noProgressTTL is how long an in-Play Game may sit with no progress before it is
	// reaped. Progress events bump Game.LastProgressAt (once gameplay exists).
	noProgressTTL = 5 * time.Minute
	// defaultReapInterval is how often the reaper sweeps the registry.
	defaultReapInterval = 30 * time.Second
)

// Reaper periodically removes dead Games from a Registry. The clock and tick interval are
// injectable so tests drive expiry deterministically without sleeping.
type Reaper struct {
	registry *Registry
	now      func() time.Time
	interval time.Duration
	// onReap, if set, is called with each Game after it has been removed from the registry.
	// It is the hook the WebSocket hub uses to push "game ended" to connected clients.
	onReap func(Game)
}

// NewReaper returns a Reaper for the given Registry using the wall clock and the default
// sweep interval.
func NewReaper(registry *Registry) *Reaper {
	return &Reaper{
		registry: registry,
		now:      time.Now,
		interval: defaultReapInterval,
	}
}

// OnReap registers a callback invoked with each Game just after it is reaped. Passing nil
// clears it. The reaper itself stays unaware of the transport; the hub wires GameEnded here.
func (rp *Reaper) OnReap(fn func(Game)) {
	rp.onReap = fn
}

// Run sweeps on a ticker until ctx is cancelled. It is meant to run in its own goroutine
// for the lifetime of the process.
func (rp *Reaper) Run(ctx context.Context) {
	ticker := time.NewTicker(rp.interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			rp.sweep()
		}
	}
}

// sweep reaps every expired Game once and returns how many were removed. It reads a
// snapshot so it never holds the registry lock while deciding. After a Game is freed from
// memory it notifies onReap (if set), which is how connected clients are told the game ended.
func (rp *Reaper) sweep() int {
	now := rp.now()
	reaped := 0
	for _, g := range rp.registry.Snapshot() {
		if rp.expired(g, now) {
			rp.registry.Delete(g.ID)
			if rp.onReap != nil {
				rp.onReap(g)
			}
			reaped++
		}
	}
	return reaped
}

func (rp *Reaper) expired(g Game, now time.Time) bool {
	switch {
	case g.Stage < StagePlay:
		return now.Sub(g.CreatedAt) > preplayTTL
	case g.Stage == StagePlay:
		return now.Sub(g.LastProgressAt) > noProgressTTL
	default:
		// Finished games carry no timer here; they are removed by other means.
		return false
	}
}
