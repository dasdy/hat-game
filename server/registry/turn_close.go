package registry

import (
	"time"

	"github.com/dasdy/hat-game/server/internal/logging"
)

// closeTurnIntoRecapLocked is the single entry path for ending an in-progress Turn into recap
// (timeout or drawable-empty Hat). Rotation does not advance until confirmTurnCloseLocked.
func (r *Registry) closeTurnIntoRecapLocked(
	game *Game, now time.Time, reason string, pending gotItBoundary,
) recapResult {
	game.enterRecapPhase(now, reason, pending)
	r.recordProgressLocked(game)
	return recapResult{
		Boundary:       GotItEnterRecap,
		Reason:         reason,
		Scores:         game.scoresCopy(),
		HatSize:        len(game.Hat),
		Turn:           turnWire(game),
		TurnScore:      game.turnScoreFromLog(),
		WordsReturning: game.wordsReturningFromLog(),
		RecapDeadline:  game.RecapDeadline.UnixMilli(),
	}
}

// recapBoundaryFromHat classifies what confirm does next from the settled Hat, after every recap
// return has run and the Penalty hold has merged: the Round continues while any Entry remains to
// draw, else the Game finishes on the final Round or a scoreboard intermission precedes the next.
// It supersedes the predicted RecapPendingBoundary so a recap edit that empties or refills the Hat
// (issue 67 neutral, issue 68 missed-to-Got-it) lands on the right boundary.
func recapBoundaryFromHat(game *Game) gotItBoundary {
	switch {
	case len(game.Hat) > 0:
		return GotItContinue
	case game.Round >= TotalRounds:
		return GotItFinished
	default:
		return GotItRoundEnded
	}
}

// confirmTurnCloseLocked finalizes recap: recompute scores, merge Penalty hold, then carry over,
// intermission, finish, or advance rotation per the settled Hat. Used by manual confirm and recap
// expiry.
func (r *Registry) confirmTurnCloseLocked(gameID string, game *Game, now time.Time) ConfirmRecapResult {
	// Capture before clearRecap wipes RecapReason: a Round boundary reached because the unit
	// emptied the Hat while the clock was still running (reason hatEmpty) carries the leftover time
	// into the next Round for the same unit (issue 75, ADR 0016). A Round that ends via timeout —
	// the last missed Entry credited in recap — has no leftover and takes the intermission path.
	emptiedMidTurn := game.RecapReason == recapReasonHatEmpty

	// Fold the CONFIRMED (post-revision) Turn log into the fun-stats telemetry before clearRecap
	// wipes it (issues 79, 80). Reading the final log is what makes a recap correction update the
	// tallies (ADR 0010).
	game.telemetry.foldTurn(game.DescriberID, game.TurnLog)

	game.recomputeScoresFromLog()
	game.rebuildPenaltyHoldFromLog()
	game.returnNeutralEntriesToHat()
	game.returnMissedEntriesToHat()
	game.clearRecap()
	game.mergePenaltyHold(r.shuffle)

	// The pending boundary was predicted when recap opened, but recap edits change the Hat:
	// neutral/missed Entries return and Penalties move to the hold (merged above), while a final
	// in-hand Entry marked Got it in recap leaves the Hat for good (issue 68). Recompute the
	// boundary from the settled Hat so the Round ends exactly when nothing remains to draw —
	// including a timeout whose last Entry was credited in recap instead of returned.
	pending := recapBoundaryFromHat(game)

	// A mid-Turn Hat exhaustion on a non-final Round carries over instead of opening an
	// intermission (issue 75, ADR 0016). CarryRemaining was captured at recap entry; keep it so the
	// resumed Turn runs only that long. Any other outcome resets it — the next Turn gets a full clock.
	if pending == GotItRoundEnded && emptiedMidTurn {
		return r.confirmRoundCarryLocked(game)
	}
	game.CarryRemaining = 0

	switch pending {
	case GotItFinished:
		// Record any Entries still unguessed as the Game ends (issue 79); a no-op in normal play
		// (the Hat is empty), then finish and assemble the fun-stats payload (issues 79, 80).
		game.telemetry.captureUnguessedAtRoundEnd(game.Hat, game.PenaltyHold)
		from := game.Stage
		game.finish(now)
		logging.StageChange(gameID, from.String(), StageFinished.String())
		return ConfirmRecapResult{
			Boundary:   GotItFinished,
			Scores:     game.scoresCopy(),
			Scoreboard: scoreboardWire(game),
			Stats:      gameStatsWire(game.telemetry.buildGameStats(game.Players, game.SealedEntries)),
		}
	case GotItRoundEnded:
		game.telemetry.captureUnguessedAtRoundEnd(game.Hat, game.PenaltyHold)
		game.armAwaitingStart()
		game.IntermissionUntil = now.Add(game.IntermissionDuration)
		return ConfirmRecapResult{
			Boundary:             GotItRoundEnded,
			Scores:               game.scoresCopy(),
			HatSize:              len(game.Hat),
			Turn:                 turnWire(game),
			Round:                game.Round,
			RoundScores:          game.roundScoresCopy(),
			IntermissionDeadline: game.IntermissionUntil.UnixMilli(),
		}
	case GotItContinue, GotItEnterRecap, GotItTurnEnded, GotItRoundCarry:
		fallthrough
	default:
		game.endTurn()
		return ConfirmRecapResult{
			Boundary: GotItContinue,
			Scores:   game.scoresCopy(),
			HatSize:  len(game.Hat),
			Turn:     turnWire(game),
		}
	}
}

// confirmRoundCarryLocked advances into the next Round without rotating: the same unit and Describer keep
// the Turn, the Hat refills, and the Turn re-arms awaiting Start so the Describer resumes under the
// new Round's rules with the leftover time (CarryRemaining, consumed by the next startTurnProgress).
// No scoreboard intermission — the clock is continuous across the boundary (issue 75, ADR 0016).
func (r *Registry) confirmRoundCarryLocked(game *Game) ConfirmRecapResult {
	// Record any Entries still unguessed as this Round closes, before the Hat refills (issue 79).
	game.telemetry.captureUnguessedAtRoundEnd(game.Hat, game.PenaltyHold)
	game.Round++
	game.RoundScores = append(game.RoundScores, game.zeroScores())
	game.refillHatFromSealed(r.shuffle)
	game.IntermissionUntil = time.Time{}
	game.armAwaitingStart() // keeps DescriberID and CarryRemaining; only clears the clock/entry
	return ConfirmRecapResult{
		Boundary:    GotItRoundCarry,
		Scores:      game.scoresCopy(),
		HatSize:     len(game.Hat),
		Turn:        turnWire(game),
		Round:       game.Round,
		RoundScores: game.roundScoresCopy(),
	}
}
