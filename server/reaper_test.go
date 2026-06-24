package main

import (
	"testing"
	"time"
)

// newReaperAt returns a reaper whose clock is pinned to now.
func newReaperAt(r *Registry, now time.Time) *Reaper {
	rp := NewReaper(r)
	rp.now = func() time.Time { return now }
	return rp
}

func TestReaperReapsPrePlayPastTTL(t *testing.T) {
	t.Parallel()
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(created)
	game := reg.Create() // stays in Configuration

	// One second before the deadline: survives.
	rpEarly := newReaperAt(reg, created.Add(preplayTTL))
	if n := rpEarly.sweep(); n != 0 {
		t.Fatalf("reaped %d at the deadline, want 0", n)
	}
	if reg.Get(game.ID) == nil {
		t.Fatalf("pre-play game reaped too early")
	}

	// Past the deadline: reaped.
	rpLate := newReaperAt(reg, created.Add(preplayTTL+time.Second))
	if n := rpLate.sweep(); n != 1 {
		t.Fatalf("reaped %d past pre-play TTL, want 1", n)
	}
	if reg.Get(game.ID) != nil {
		t.Fatalf("pre-play game past TTL was not reaped")
	}
}

func TestReaperReapsInPlayNoProgress(t *testing.T) {
	t.Parallel()
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(created)
	game := reg.Create()
	// Move it into Play with progress recorded well after the pre-play window, so we know
	// only the no-progress rule can reap it.
	progress := created.Add(time.Hour)
	stored := reg.Get(game.ID)
	stored.Stage = StagePlay
	stored.LastProgressAt = progress

	// Recent progress: survives even though it is long past the pre-play TTL.
	rpFresh := newReaperAt(reg, progress.Add(noProgressTTL))
	if n := rpFresh.sweep(); n != 0 {
		t.Fatalf("reaped %d in-play with recent progress, want 0", n)
	}
	if reg.Get(game.ID) == nil {
		t.Fatalf("in-play game with recent progress was reaped")
	}

	// No progress past the TTL: reaped.
	rpStale := newReaperAt(reg, progress.Add(noProgressTTL+time.Second))
	if n := rpStale.sweep(); n != 1 {
		t.Fatalf("reaped %d in-play past no-progress TTL, want 1", n)
	}
	if reg.Get(game.ID) != nil {
		t.Fatalf("stalled in-play game was not reaped")
	}
}

func TestReaperOnReapFiresForReapedGame(t *testing.T) {
	t.Parallel()
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(created)
	game := reg.Create() // stays in Configuration, will trip the pre-play cap

	var reaped []string
	rp := newReaperAt(reg, created.Add(preplayTTL+time.Second))
	rp.OnReap(func(g Game) { reaped = append(reaped, g.ID) })

	if n := rp.sweep(); n != 1 {
		t.Fatalf("reaped %d, want 1", n)
	}
	if len(reaped) != 1 || reaped[0] != game.ID {
		t.Fatalf("onReap got %v, want [%s]", reaped, game.ID)
	}
}

func TestReaperLeavesFinishedAndFreshGames(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)

	fresh := reg.Create()

	old := reg.Create()
	reg.Get(old.ID).Stage = StageFinished // finished games carry no timer here

	rp := newReaperAt(reg, now.Add(24*time.Hour))
	if n := rp.sweep(); n != 1 {
		// only `fresh` (still in Configuration, now way past pre-play TTL) should go.
		t.Fatalf("reaped %d, want 1 (the stale pre-play game)", n)
	}
	if reg.Get(fresh.ID) != nil {
		t.Fatalf("stale pre-play game should have been reaped")
	}
	if reg.Get(old.ID) == nil {
		t.Fatalf("finished game should not be reaped by the timers")
	}
}
