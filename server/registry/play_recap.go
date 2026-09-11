package registry

import (
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

// recapResult carries the outcome of entering or updating Turn recap.
type recapResult struct {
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
func (r *Registry) ReviseTurnOutcome(gameID, playerID string, revisions []domain.TurnRevision) (recapResult, error) {
	return mutateLocked(r, gameID, func(game *domain.Game) (recapResult, error) {
		if !game.InRecap() {
			return recapResult{}, domain.CommandError{Code: "NOT_IN_RECAP"}
		}
		for _, rev := range revisions {
			if err := game.ApplyRevision(rev); err != nil {
				return recapResult{}, err
			}
		}
		// Keep the live cumulative Scores in step with the revised log so the running
		// scoreboard matches the turn-score preview before confirm (final recompute on confirm).
		game.RecomputeScoresFromLog()
		return recapResult{
			Boundary:       domain.GotItEnterRecap,
			Reason:         game.RecapReason,
			Scores:         game.ScoresCopy(),
			HatSize:        len(game.Hat),
			Turn:           turnWire(game),
			TurnScore:      game.TurnScoreFromLog(),
			WordsReturning: game.WordsReturningFromLog(),
			RecapDeadline:  game.RecapDeadline.UnixMilli(),
			Log:            turnLogWire(game),
		}, nil
	}, guardDescriberRecap(playerID))
}

// ConfirmTurnRecap finalizes Turn recap: recompute scores, merge Penalty hold, advance rotation.
func (r *Registry) ConfirmTurnRecap(gameID, playerID string) (ConfirmRecapResult, error) {
	return mutateLocked(r, gameID, func(game *domain.Game) (ConfirmRecapResult, error) {
		if !game.InRecap() {
			return ConfirmRecapResult{}, domain.CommandError{Code: "NOT_IN_RECAP"}
		}
		now := r.now()
		r.recordProgressLocked(game)
		return r.confirmTurnCloseLocked(gameID, game, now), nil
	}, guardDescriberRecap(playerID))
}

func guardDescriberRecap(playerID string) gameGuard {
	return func(game *domain.Game) error {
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
	Payload     map[string]any
}

// RecapConfirmTransition is emitted after recap confirm.
type RecapConfirmTransition struct {
	GameID  string
	Result  ConfirmRecapResult
	Payload map[string]any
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
		result := r.confirmTurnCloseLocked(gameID, game, now)
		r.recordProgressLocked(game)
		transitions = append(transitions, RecapConfirmTransition{
			GameID:  gameID,
			Result:  result,
			Payload: RecapConfirmPayload(result),
		})
	}
	return transitions
}

func RecapConfirmPayload(result ConfirmRecapResult) map[string]any {
	payload := map[string]any{
		"scores":  result.Scores,
		"hatSize": result.HatSize,
		"turn":    result.Turn,
	}
	if result.Scoreboard != nil {
		payload["scoreboard"] = result.Scoreboard
	}
	if result.Boundary == domain.GotItRoundEnded {
		payload["round"] = result.Round
		payload["roundScores"] = result.RoundScores
		payload["intermissionDeadline"] = result.IntermissionDeadline
	}
	// A Round carry-over lands on the next Round's opening Turn directly (no intermission): the
	// same unit keeps describing, so the confirm event carries the new Round and its zeroed subtotal
	// and the awaitingStart Turn (with carryRemainingMs) rather than an intermission deadline (issue 75).
	if result.Boundary == domain.GotItRoundCarry {
		payload["round"] = result.Round
		payload["roundScores"] = result.RoundScores
	}
	if result.Boundary == domain.GotItFinished {
		payload["stage"] = domain.StageFinished.String()
		if result.Stats != nil {
			payload["stats"] = result.Stats
		}
	}
	return payload
}

func buildTurnRecapPayload(game *domain.Game, includeLogText bool) map[string]any {
	payload := map[string]any{
		"reason":         game.RecapReason,
		"turn":           turnWire(game),
		"scores":         game.ScoresCopy(),
		"hatSize":        len(game.Hat),
		"turnScore":      game.TurnScoreFromLog(),
		"wordsReturning": game.WordsReturningFromLog(),
		"recapDeadline":  game.RecapDeadline.UnixMilli(),
	}
	if includeLogText {
		payload["log"] = turnLogWire(game)
	}
	return payload
}
