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
		Log:            game.turnLogWire(),
	}
}

// confirmTurnClose finalizes recap: recompute scores, merge Penalty hold, then advance rotation,
// intermission, or finish per RecapPendingBoundary. Used by manual confirm and recap expiry.
func (r *Registry) confirmTurnClose(gameID string, game *Game, now time.Time) confirmRecapResult {
	game.recomputeScoresFromLog()
	game.rebuildPenaltyHoldFromLog()
	pending := game.RecapPendingBoundary
	r.clearRecap(game)
	r.mergePenaltyHold(game)

	// Recap may have opened for a round/game boundary, but revised Penalties put Entries back
	// in the Hat — the Round continues with another Turn instead of ending.
	if (pending == gotItRoundEnded || pending == gotItFinished) && len(game.Hat) > 0 {
		pending = gotItContinue
	}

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
