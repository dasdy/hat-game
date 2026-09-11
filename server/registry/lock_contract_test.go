package registry

import (
	"sync"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

// Compile-time assertions: expect-lock helpers take lockedGame, not *domain.Game.
// Reverting a signature to *domain.Game fails this file's compile.
type (
	resolveOutcomeFn = func(*Registry, lockedGame, time.Time) GotItResult
	startRoundFn     = func(*Registry, lockedGame)
	recordProgressFn = func(*Registry, lockedGame)
	confirmCarryFn   = func(*Registry, lockedGame) ConfirmRecapResult
	reclaimFn        = func(*Registry, lockedGame, *domain.Player) JoinResult
	closeRecapFn     = func(*Registry, lockedGame, time.Time, string, domain.GotItBoundary) recapResult
	confirmCloseFn   = func(*Registry, string, lockedGame, time.Time) ConfirmRecapResult
)

var (
	_ resolveOutcomeFn = (*Registry).resolveEntryOutcomeLocked
	_ startRoundFn     = (*Registry).startNextRoundLocked
	_ recordProgressFn = (*Registry).recordProgressLocked
	_ confirmCarryFn   = (*Registry).confirmRoundCarryLocked
	_ reclaimFn        = (*Registry).reclaimLocked
	_ closeRecapFn     = (*Registry).closeTurnIntoRecapLocked
	_ confirmCloseFn   = (*Registry).confirmTurnCloseLocked
)

// TestConcurrentCommandsOneGame hammers play commands and guarded reads against one live Game.
// Errors such as NOT_DESCRIBER / TURN_NOT_ACTIVE are expected; the race detector is the assertion.
func TestConcurrentCommandsOneGame(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "alpha", "bravo", "charlie", "delta")
	describer := players[0].Player.ID
	other := players[1].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	const (
		workers    = 12
		iterations = 40
	)
	var waitGroup sync.WaitGroup
	waitGroup.Add(workers)
	for worker := range workers {
		go func(worker int) {
			defer waitGroup.Done()
			for i := range iterations {
				hammerOneGameCommand(reg, gameID, describer, other, worker+i)
			}
		}(worker)
	}
	waitGroup.Wait()

	stored := reg.Get(gameID)
	if stored == nil {
		t.Fatal("game missing after concurrent commands")
	}
	switch stored.Stage {
	case domain.StagePlay, domain.StageFinished:
	case domain.StageConfiguration, domain.StageSubmission:
		t.Fatalf("Stage = %v after concurrent commands, want Play or Finished", stored.Stage)
	}
	if stored.Stage == domain.StagePlay {
		switch stored.Phase {
		case domain.PhaseAwaitingStart, domain.PhaseInProgress, domain.PhaseRecap:
		default:
			t.Fatalf("Phase = %v inconsistent with Play", stored.Phase)
		}
	}
}

func hammerOneGameCommand(reg *Registry, gameID, describer, other string, n int) {
	switch n % 8 {
	case 0:
		_, _ = reg.GotIt(gameID, describer, "")
	case 1:
		_, _ = reg.Penalty(gameID, describer)
	case 2:
		_, _ = reg.StartTurn(gameID, describer)
	case 3:
		_, _ = reg.ConfirmTurnRecap(gameID, describer)
	case 4:
		_, _ = reg.GotIt(gameID, other, "")
	case 5:
		_, _, _ = reg.ScopedSnapshot(gameID, describer)
	case 6:
		_, _ = reg.HostID(gameID)
		_, _ = reg.HandoffSafe(gameID)
	default:
		_, _ = reg.ScopeOf(gameID)
	}
}
