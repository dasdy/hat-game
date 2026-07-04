package main

import "time"

// closeTurnIntoRecap is the single entry path for ending an in-progress Turn into recap
// (timeout or drawable-empty Hat). Rotation does not advance until confirmTurnClose.
func (r *Registry) closeTurnIntoRecap(
	game *Game, now time.Time, reason string, pending gotItBoundary,
) recapResult {
	game.enterRecapPhase(now, reason, pending)
	r.recordProgressLocked(game)
	return recapResult{
		Boundary:       gotItEnterRecap,
		Reason:         reason,
		Scores:         game.scoresWire(),
		HatSize:        len(game.Hat),
		Turn:           game.turnWire(),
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
		return gotItContinue
	case game.Round >= totalRounds:
		return gotItFinished
	default:
		return gotItRoundEnded
	}
}

// confirmTurnClose finalizes recap: recompute scores, merge Penalty hold, then advance rotation,
// intermission, or finish per RecapPendingBoundary. Used by manual confirm and recap expiry.
func (r *Registry) confirmTurnClose(gameID string, game *Game, now time.Time) confirmRecapResult {
	game.recomputeScoresFromLog()
	game.rebuildPenaltyHoldFromLog()
	game.returnNeutralEntriesToHat()
	game.returnMissedEntriesToHat()
	r.clearRecap(game)
	r.mergePenaltyHold(game)

	// The pending boundary was predicted when recap opened, but recap edits change the Hat:
	// neutral/missed Entries return and Penalties move to the hold (merged above), while a final
	// in-hand Entry marked Got it in recap leaves the Hat for good (issue 68). Recompute the
	// boundary from the settled Hat so the Round ends exactly when nothing remains to draw —
	// including a timeout whose last Entry was credited in recap instead of returned.
	pending := recapBoundaryFromHat(game)

	switch pending {
	case gotItFinished:
		from := game.Stage
		game.finish(now)
		logStageChange(gameID, from, StageFinished)
		return confirmRecapResult{
			Boundary:   gotItFinished,
			Scores:     game.scoresWire(),
			Scoreboard: game.scoreboardWire(),
		}
	case gotItRoundEnded:
		game.armAwaitingStart()
		game.IntermissionUntil = now.Add(game.IntermissionDuration)
		return confirmRecapResult{
			Boundary:             gotItRoundEnded,
			Scores:               game.scoresWire(),
			HatSize:              len(game.Hat),
			Turn:                 game.turnWire(),
			Round:                game.Round,
			RoundScores:          game.roundScoresWire(),
			IntermissionDeadline: game.IntermissionUntil.UnixMilli(),
		}
	case gotItContinue, gotItEnterRecap, gotItTurnEnded:
		fallthrough
	default:
		game.endTurn()
		return confirmRecapResult{
			Boundary: gotItContinue,
			Scores:   game.scoresWire(),
			HatSize:  len(game.Hat),
			Turn:     game.turnWire(),
		}
	}
}
