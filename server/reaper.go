package main

import (
	"context"
	"time"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/internal/logging"
	"github.com/dasdy/hat-game/server/registry"
)

// These windows are load-bearing, not nice-to-have: memory is the only resource a
// transient, in-memory game can leak (ADR 0001), so the reaper is the sole backstop.
const (
	// preplayTTL is how long a Game has to reach Play (covers Configuration + Submission)
	// before it is reaped.
	preplayTTL = 1 * time.Hour
	// noProgressTTL is how long an in-Play Game may sit with no progress before it is
	// reaped. Progress events bump Game.LastProgressAt (once gameplay exists).
	noProgressTTL = 1 * time.Hour
	// finishedTTL is how long a Finished Game may remain in the registry before silent
	// server-side cleanup (issue 43). Clients already saw the final board; no gameEnded push.
	finishedTTL = 30 * time.Minute
	// defaultReapInterval is how often the reaper sweeps the registry.
	defaultReapInterval = 30 * time.Second
)

// Reaper periodically removes dead Games from a Registry. The clock and tick interval are
// injectable so tests drive expiry deterministically without sleeping.
type Reaper struct {
	reg      *registry.Registry
	now      func() time.Time
	interval time.Duration
	// onReap, if set, is called with each Game after it has been removed from the registry.
	// It is the hook the WebSocket hub uses to push "game ended" to connected clients.
	onReap func(domain.Game)
	// onHostChanged, if set, is called for each Host hand-off a sweep finalizes (grace window
	// lapsed). It is the hook the hub uses to broadcast the new Host to connected clients.
	onHostChanged func(registry.HostChange)
	// afterExpireDecision, if set, runs after a snapshot Game looks expired and before DeleteIf.
	// Tests use it to inject progress between observation and the compare-and-delete.
	afterExpireDecision func(gameID string)
}

// NewReaper returns a Reaper for the given Registry using the wall clock and the default
// sweep interval.
func NewReaper(reg *registry.Registry) *Reaper {
	return &Reaper{
		reg:      reg,
		now:      time.Now,
		interval: defaultReapInterval,
	}
}

// OnReap registers a callback invoked with each Game just after it is reaped. Passing nil
// clears it. The reaper itself stays unaware of the transport; the hub wires GameEnded here.
func (rp *Reaper) OnReap(fn func(domain.Game)) {
	rp.onReap = fn
}

// OnHostChanged registers a callback invoked for each Host hand-off a sweep finalizes. Passing
// nil clears it. The hub wires HostChanged here so the transfer reaches connected clients.
func (rp *Reaper) OnHostChanged(fn func(registry.HostChange)) {
	rp.onHostChanged = fn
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
			if reaped := rp.sweep(); reaped > 0 {
				logging.ReapSweep(reaped)
			}
		}
	}
}

// sweep reaps every expired Game once and returns how many were removed. It reads a
// snapshot so it never holds the registry lock while deciding. After a Game is freed from
// memory it notifies onReap (if set), which is how connected clients are told the game ended.
func (rp *Reaper) sweep() int {
	now := rp.now()
	// Finalize lapsed grace windows first: a Host who never returned hands off to a connected
	// Player rather than the game silently waiting out its TTL. This mutates live Games (unlike
	// the reap pass below, which reads a snapshot) so it goes through the registry's lock.
	for _, change := range rp.reg.SweepGrace(now) {
		logging.HostTransfer(change.GameID, change.OldHostID, change.HostID)
		if rp.onHostChanged != nil {
			rp.onHostChanged(change)
		}
	}
	reaped := 0
	for _, game := range rp.reg.Snapshot() {
		reason, age, ok := rp.expired(game, now)
		if !ok {
			continue
		}
		if rp.afterExpireDecision != nil {
			rp.afterExpireDecision(game.ID)
		}
		// Re-check under the write lock: a command may have bumped LastProgressAt or advanced
		// Stage between the snapshot and here. Unconditional Delete would drop that live Game.
		deleted := rp.reg.DeleteIf(game.ID, func(live *domain.Game) bool {
			_, _, still := rp.expired(*live, now)
			return still
		})
		if !deleted {
			continue
		}
		logging.GameReaped(game.ID, reason, game.Stage.String(), age)
		if rp.onReap != nil {
			rp.onReap(game)
		}
		reaped++
	}
	return reaped
}

func (rp *Reaper) expired(game domain.Game, now time.Time) (string, time.Duration, bool) {
	switch {
	case game.Stage < domain.StagePlay:
		age := now.Sub(game.CreatedAt)
		if age > preplayTTL {
			return "preplay_expired", age, true
		}
	case game.Stage == domain.StagePlay:
		age := now.Sub(game.LastProgressAt)
		if age > noProgressTTL {
			return "no_progress", age, true
		}
	case game.Stage == domain.StageFinished:
		age := now.Sub(game.FinishedAt)
		if age > finishedTTL {
			return "finished_expired", age, true
		}
	}
	return "", 0, false
}
