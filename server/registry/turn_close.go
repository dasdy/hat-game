package registry

import (
	"time"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/internal/logging"
)

// closeTurnIntoRecapLocked is the single entry path for ending an in-progress Turn into recap
// (timeout or drawable-empty Hat). Rotation does not advance until confirmTurnCloseLocked.
func (r *Registry) closeTurnIntoRecapLocked(
	game lockedGame, now time.Time, reason string, pending domain.GotItBoundary,
) recapResult {
	game.EnterRecapPhase(now, reason, pending)
	r.recordProgressLocked(game)
	return recapResult{
		Boundary:       domain.GotItEnterRecap,
		Reason:         reason,
		Scores:         game.ScoresCopy(),
		HatSize:        len(game.Hat),
		Turn:           turnWire(game.Game),
		TurnScore:      game.TurnScoreFromLog(),
		WordsReturning: game.WordsReturningFromLog(),
		RecapDeadline:  game.RecapDeadline.UnixMilli(),
	}
}

// confirmTurnCloseLocked finalizes recap: recompute scores, merge Penalty hold, then carry over,
// intermission, finish, or advance rotation per the settled Hat. Used by manual confirm and recap
// expiry.
func (r *Registry) confirmTurnCloseLocked(gameID string, game lockedGame, now time.Time) ConfirmRecapResult {
	// Capture before clearRecap wipes RecapReason: a Round boundary reached because the unit
	// emptied the Hat while the clock was still running (reason hatEmpty) carries the leftover time
	// into the next Round for the same unit (issue 75, ADR 0016). A Round that ends via timeout —
	// the last missed Entry credited in recap — has no leftover and takes the intermission path.
	emptiedMidTurn := game.RecapReason == domain.RecapReasonHatEmpty

	// Fold the CONFIRMED (post-revision) Turn log into the fun-stats telemetry before clearRecap
	// wipes it (issues 79, 80). Reading the final log is what makes a recap correction update the
	// tallies (ADR 0010).
	game.FoldConfirmedTurn()

	game.RecomputeScoresFromLog()
	game.RebuildPenaltyHoldFromLog()
	game.ReturnNeutralEntriesToHat()
	game.ReturnMissedEntriesToHat()
	game.ClearRecap()
	game.MergePenaltyHold(r.shuffle)

	// The pending boundary was predicted when recap opened, but recap edits change the Hat:
	// neutral/missed Entries return and Penalties move to the hold (merged above), while a final
	// in-hand Entry marked Got it in recap leaves the Hat for good (issue 68). Recompute the
	// boundary from the settled Hat so the Round ends exactly when nothing remains to draw —
	// including a timeout whose last Entry was credited in recap instead of returned.
	pending := domain.RecapBoundaryFromHat(game.Game)

	// A mid-Turn Hat exhaustion on a non-final Round carries over instead of opening an
	// intermission (issue 75, ADR 0016). CarryRemaining was captured at recap entry; keep it so the
	// resumed Turn runs only that long. Any other outcome resets it — the next Turn gets a full clock.
	if pending == domain.GotItRoundEnded && emptiedMidTurn {
		return r.confirmRoundCarryLocked(game)
	}
	game.CarryRemaining = 0

	switch pending {
	case domain.GotItFinished:
		// Record any Entries still unguessed as the Game ends (issue 79); a no-op in normal play
		// (the Hat is empty), then finish and assemble the fun-stats payload (issues 79, 80).
		game.CaptureUnguessedAtRoundEnd()
		from := game.Stage
		game.Finish(now)
		logging.StageChange(gameID, from.String(), domain.StageFinished.String())
		return ConfirmRecapResult{
			Boundary:   domain.GotItFinished,
			Scores:     game.ScoresCopy(),
			Scoreboard: scoreboardWire(game.Game),
			Stats:      gameStatsWire(game.BuildStats()),
		}
	case domain.GotItRoundEnded:
		game.CaptureUnguessedAtRoundEnd()
		game.ArmAwaitingStart()
		game.IntermissionUntil = now.Add(game.IntermissionDuration)
		return ConfirmRecapResult{
			Boundary:             domain.GotItRoundEnded,
			Scores:               game.ScoresCopy(),
			HatSize:              len(game.Hat),
			Turn:                 turnWire(game.Game),
			Round:                game.Round,
			RoundScores:          game.RoundScoresCopy(),
			IntermissionDeadline: game.IntermissionUntil.UnixMilli(),
		}
	case domain.GotItContinue, domain.GotItEnterRecap, domain.GotItTurnEnded, domain.GotItRoundCarry:
		fallthrough
	default:
		game.EndTurn()
		return ConfirmRecapResult{
			Boundary: domain.GotItContinue,
			Scores:   game.ScoresCopy(),
			HatSize:  len(game.Hat),
			Turn:     turnWire(game.Game),
		}
	}
}

// confirmRoundCarryLocked advances into the next Round without rotating: the same unit and Describer keep
// the Turn, the Hat refills, and the Turn re-arms awaiting Start so the Describer resumes under the
// new Round's rules with the leftover time (CarryRemaining, consumed by the next startTurnProgress).
// No scoreboard intermission — the clock is continuous across the boundary (issue 75, ADR 0016).
func (r *Registry) confirmRoundCarryLocked(game lockedGame) ConfirmRecapResult {
	// Record any Entries still unguessed as this Round closes, before the Hat refills (issue 79).
	game.CaptureUnguessedAtRoundEnd()
	game.Round++
	game.RoundScores = append(game.RoundScores, game.ZeroScores())
	game.RefillHatFromSealed(r.shuffle)
	game.IntermissionUntil = time.Time{}
	game.ArmAwaitingStart() // keeps DescriberID and CarryRemaining; only clears the clock/entry
	return ConfirmRecapResult{
		Boundary:    domain.GotItRoundCarry,
		Scores:      game.ScoresCopy(),
		HatSize:     len(game.Hat),
		Turn:        turnWire(game.Game),
		Round:       game.Round,
		RoundScores: game.RoundScoresCopy(),
	}
}
