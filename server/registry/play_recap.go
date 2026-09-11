package registry

import (
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

// recapResult carries the outcome of entering or updating Turn recap.
type recapResult struct {
	Seq            uint64
	Boundary       domain.GotItBoundary
	Reason         string
	Scores         map[string]int
	HatSize        int
	Turn           TurnWire
	TurnScore      int
	WordsReturning int
	RecapDeadline  int64
	Log            []TurnLogEntryWire
	// Round-ended / finished after confirm (populated only on confirmTurnRecap):
	Round                int
	RoundScores          []map[string]int
	IntermissionDeadline int64
	Scoreboard           *ScoreboardWire
}

// ConfirmRecapResult is what confirmTurnRecap produces for hub fan-out.
type ConfirmRecapResult struct {
	Seq                  uint64
	FollowupSeq          uint64 // stageChanged/roundEnded after confirm; 0 when none
	Boundary             domain.GotItBoundary
	Scores               map[string]int
	HatSize              int
	Turn                 TurnWire
	Round                int
	RoundScores          []map[string]int
	IntermissionDeadline int64
	Scoreboard           *ScoreboardWire
	// Stats is the fun-stats / awards payload, set only when the confirmed Turn finished the Game
	// (issues 79, 80).
	Stats *GameStatsWire
}

// ReviseTurnOutcome updates Turn log rows during recap before confirm (ADR 0010).
func (r *Registry) ReviseTurnOutcome(
	gameID, playerID string, revisions []domain.TurnRevision, seatEpoch ...uint64,
) (recapResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (recapResult, error) {
		if !game.InRecap() {
			return recapResult{}, domain.CommandError{Code: "NOT_IN_RECAP"}
		}
		if err := game.ApplyRevisions(revisions); err != nil {
			return recapResult{}, err
		}
		// Keep the live cumulative Scores in step with the revised log so the running
		// scoreboard matches the turn-score preview before confirm (final recompute on confirm).
		game.RecomputeScoresFromLog()
		return recapResult{
			Seq:            game.nextEventSeq(),
			Boundary:       domain.GotItEnterRecap,
			Reason:         game.RecapReason,
			Scores:         game.ScoresCopy(),
			HatSize:        len(game.Hat),
			Turn:           turnWire(game.Game),
			TurnScore:      game.TurnScoreFromLog(),
			WordsReturning: game.WordsReturningFromLog(),
			RecapDeadline:  game.RecapDeadline.UnixMilli(),
			Log:            turnLogWire(game.Game),
		}, nil
	}, guardDescriberRecap(playerID), guardSeatEpoch(playerID, optionalEpoch(seatEpoch)))
}

// ConfirmTurnRecap finalizes Turn recap: recompute scores, merge Penalty hold, advance rotation.
func (r *Registry) ConfirmTurnRecap(gameID, playerID string, seatEpoch ...uint64) (ConfirmRecapResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (ConfirmRecapResult, error) {
		if !game.InRecap() {
			return ConfirmRecapResult{}, domain.CommandError{Code: "NOT_IN_RECAP"}
		}
		now := r.now()
		r.recordProgressLocked(game)
		result := r.confirmTurnCloseLocked(gameID, game, now)
		return stampConfirmSeqs(game, result), nil
	}, guardDescriberRecap(playerID), guardSeatEpoch(playerID, optionalEpoch(seatEpoch)))
}

func guardDescriberRecap(playerID string) gameGuard {
	return func(game lockedGame) error {
		if game.Stage != domain.StagePlay {
			return domain.CommandError{Code: "WRONG_STAGE"}
		}
		if !game.InRecap() {
			return domain.CommandError{Code: "NOT_IN_RECAP"}
		}
		if playerID == "" || playerID != game.DescriberID {
			return domain.CommandError{Code: "NOT_DESCRIBER"}
		}
		return nil
	}
}

// RecapTransition is a Turn recap event ready for hub fan-out.
type RecapTransition struct {
	GameID      string
	DescriberID string
	Scope       GameScope
	Payload     TurnRecapWire
	Seq         uint64
}

// RecapConfirmTransition is emitted after recap confirm.
type RecapConfirmTransition struct {
	GameID  string
	Result  ConfirmRecapResult
	Payload RecapConfirmedWire
}

// ExpireRecaps auto-confirms every recap whose deadline has lapsed.
func (r *Registry) ExpireRecaps(now time.Time) []RecapConfirmTransition {
	r.mu.Lock()
	defer r.mu.Unlock()
	transitions := make([]RecapConfirmTransition, 0)
	for _, game := range r.games {
		if game.Stage != domain.StagePlay || !game.InRecap() ||
			game.RecapDeadline.IsZero() || !now.After(game.RecapDeadline) {
			continue
		}
		gameID := game.ID
		result := r.confirmTurnCloseLocked(gameID, hold(game), now)
		r.recordProgressLocked(hold(game))
		result = stampConfirmSeqs(hold(game), result)
		transitions = append(transitions, RecapConfirmTransition{
			GameID:  gameID,
			Result:  result,
			Payload: RecapConfirmPayload(result),
		})
	}
	return transitions
}

func RecapConfirmPayload(result ConfirmRecapResult) RecapConfirmedWire {
	payload := RecapConfirmedWire{
		Scores:     result.Scores,
		HatSize:    result.HatSize,
		Turn:       result.Turn,
		Scoreboard: result.Scoreboard,
	}
	switch result.Boundary {
	case domain.GotItRoundEnded:
		payload.Round = &result.Round
		payload.RoundScores = result.RoundScores
		payload.IntermissionDeadline = &result.IntermissionDeadline
	case domain.GotItRoundCarry:
		// A Round carry-over lands on the next Round's opening Turn directly (no intermission): the
		// same unit keeps describing, so the confirm event carries the new Round and its zeroed
		// subtotal and the awaitingStart Turn (with carryRemainingMs) rather than a deadline (issue 75).
		payload.Round = &result.Round
		payload.RoundScores = result.RoundScores
	case domain.GotItFinished:
		payload.Stage = domain.StageFinished.String()
		payload.Stats = result.Stats
	case domain.GotItContinue, domain.GotItEnterRecap, domain.GotItTurnEnded:
		// A confirm never settles on these: they are live Turn outcomes, not recap boundaries.
	}
	return payload
}

// buildTurnRecapPayload projects a Game in recap. The Log is always included: ScopeEventPayload
// is what withholds it from non-Describers (ADR 0010), so this no longer takes the "should the
// log be in here" question the old includeLogText parameter asked at every call site.
func buildTurnRecapPayload(game *domain.Game) TurnRecapWire {
	return TurnRecapWire{
		Reason:         game.RecapReason,
		Turn:           turnWire(game),
		Scores:         game.ScoresCopy(),
		HatSize:        len(game.Hat),
		TurnScore:      game.TurnScoreFromLog(),
		WordsReturning: game.WordsReturningFromLog(),
		RecapDeadline:  game.RecapDeadline.UnixMilli(),
		Log:            turnLogWire(game),
	}
}

func stampConfirmSeqs(game lockedGame, result ConfirmRecapResult) ConfirmRecapResult {
	result.Seq = game.nextEventSeq()
	if result.Boundary == domain.GotItRoundEnded || result.Boundary == domain.GotItFinished {
		result.FollowupSeq = game.nextEventSeq()
	}
	return result
}
