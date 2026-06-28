package main

import (
	"maps"
	"time"
)

const (
	gotItEnterRecap gotItBoundary = iota + 10 // recap phase entered; confirm advances RecapPendingBoundary
)

// recapResult carries the outcome of entering or updating Turn recap.
type recapResult struct {
	Boundary       gotItBoundary
	Reason         string
	Scores         map[string]int
	HatSize        int
	Turn           turnWire
	TurnScore      int
	WordsReturning int
	RecapDeadline  int64
	Log            []turnLogEntryWire
	// Round-ended / finished after confirm (populated only on confirmTurnRecap):
	Round                int
	RoundScores          []map[string]int
	IntermissionDeadline int64
	Scoreboard           *scoreboardWire
}

// confirmRecapResult is what confirmTurnRecap produces for hub fan-out.
type confirmRecapResult struct {
	Boundary             gotItBoundary
	Scores               map[string]int
	HatSize              int
	Turn                 turnWire
	Round                int
	RoundScores          []map[string]int
	IntermissionDeadline int64
	Scoreboard           *scoreboardWire
}

func (g *Game) turnWire() turnWire {
	view := turnWire{TeamID: g.activeTeamID(), DescriberID: g.DescriberID, Phase: turnPhaseAwaitingStart}
	if g.InRecap {
		view.Phase = turnPhaseRecap
		if !g.RecapDeadline.IsZero() {
			view.RecapDeadline = g.RecapDeadline.UnixMilli()
		}
		return view
	}
	if g.TurnActive {
		view.Phase = turnPhaseInProgress
		view.Deadline = g.Deadline.UnixMilli()
	}
	return view
}

func (g *Game) snapshotTurnRecapSummary() *turnRecapSummaryWire {
	if !g.InRecap {
		return nil
	}
	return &turnRecapSummaryWire{
		Reason:         g.RecapReason,
		TurnScore:      g.turnScoreFromLog(),
		WordsReturning: g.wordsReturningFromLog(),
	}
}

func (g *Game) recapDeadlineForSnapshot() int64 {
	if !g.InRecap || g.RecapDeadline.IsZero() {
		return 0
	}
	return g.RecapDeadline.UnixMilli()
}

func (g *Game) appendTurnLogGot(guesserID string) {
	if g.CurrentEntry == nil {
		return
	}
	g.TurnLog = append(g.TurnLog, turnLogEntry{
		EntryID:   g.CurrentEntry.ID,
		Text:      g.CurrentEntry.Text,
		Outcome:   turnOutcomeGot,
		GuesserID: guesserID,
	})
}

func (g *Game) appendTurnLogPenalty() {
	if g.CurrentEntry == nil {
		return
	}
	g.TurnLog = append(g.TurnLog, turnLogEntry{
		EntryID: g.CurrentEntry.ID,
		Text:    g.CurrentEntry.Text,
		Outcome: turnOutcomePenalty,
	})
}

func (g *Game) appendTurnLogMissed(entry hatEntry) {
	g.TurnLog = append(g.TurnLog, turnLogEntry{
		EntryID: entry.ID,
		Text:    entry.Text,
		Outcome: turnOutcomeMissed,
	})
}

func (g *Game) snapshotTurnBaselines() {
	g.ScoresAtTurnStart = g.scoresWire()
	if g.Round >= 1 && len(g.RoundScores) >= g.Round {
		g.RoundScoresAtTurnStart = maps.Clone(g.RoundScores[g.Round-1])
	} else {
		g.RoundScoresAtTurnStart = g.zeroScores()
	}
	g.TurnLog = nil
}

func (g *Game) turnScoreFromLog() int {
	score := 0
	describer := g.DescriberID
	for _, row := range g.TurnLog {
		switch row.Outcome {
		case turnOutcomeGot:
			if g.PlayFormat != PlayFormatFreeForAll {
				score++
			} else {
				score += 2
				if row.GuesserID != "" && row.GuesserID != describer {
					score++ // aggregate includes guesser credit in FFA preview
				}
			}
		case turnOutcomePenalty:
			score--
		case turnOutcomeMissed:
		}
	}
	return score
}

func (g *Game) wordsReturningFromLog() int {
	count := 0
	for _, row := range g.TurnLog {
		if row.Outcome == turnOutcomePenalty || row.Outcome == turnOutcomeMissed {
			count++
		}
	}
	return count
}

func (g *Game) turnLogWire() []turnLogEntryWire {
	out := make([]turnLogEntryWire, 0, len(g.TurnLog))
	for _, row := range g.TurnLog {
		out = append(out, turnLogEntryWire(row))
	}
	return out
}

func (g *Game) findSealedEntry(entryID string) hatEntry {
	for _, e := range g.SealedEntries {
		if e.ID == entryID {
			return e
		}
	}
	for _, e := range g.Hat {
		if e.ID == entryID {
			return e
		}
	}
	for _, e := range g.PenaltyHold {
		if e.ID == entryID {
			return e
		}
	}
	return hatEntry{ID: entryID}
}

func (g *Game) recomputeScoresFromLog() {
	if g.ScoresAtTurnStart == nil {
		return
	}
	maps.Copy(g.Scores, g.ScoresAtTurnStart)
	roundIdx := g.Round - 1
	g.RoundScores[roundIdx] = maps.Clone(g.RoundScoresAtTurnStart)
	describer := g.DescriberID
	unit := g.activeTeamID()
	for _, row := range g.TurnLog {
		switch row.Outcome {
		case turnOutcomeGot:
			if g.PlayFormat != PlayFormatFreeForAll {
				g.Scores[unit]++
				g.RoundScores[roundIdx][unit]++
			} else {
				g.Scores[describer] += 2
				g.RoundScores[roundIdx][describer] += 2
				if row.GuesserID != "" && row.GuesserID != describer && g.playerByID(row.GuesserID) != nil {
					g.Scores[row.GuesserID]++
					g.RoundScores[roundIdx][row.GuesserID]++
				}
			}
		case turnOutcomePenalty:
			g.Scores[unit]--
			g.RoundScores[roundIdx][unit]--
		case turnOutcomeMissed:
		}
	}
}

func (g *Game) rebuildPenaltyHoldFromLog() {
	g.PenaltyHold = nil
	unit := g.activeTeamID()
	for _, row := range g.TurnLog {
		if row.Outcome != turnOutcomePenalty {
			continue
		}
		held := g.findSealedEntry(row.EntryID)
		held.Text = row.Text
		held.RestrictedFromUnitID = unit
		g.PenaltyHold = append(g.PenaltyHold, held)
		g.syncSealedRestriction(held.ID, unit)
	}
}

func (r *Registry) beginRecap(
	game *Game, now time.Time, reason string, pending gotItBoundary,
) recapResult {
	game.TurnActive = false
	game.Deadline = time.Time{}
	game.CurrentEntry = nil
	game.clearStrokes()
	game.InRecap = true
	game.RecapReason = reason
	game.RecapPendingBoundary = pending
	game.RecapDeadline = now.Add(game.RecapDuration)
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

func (r *Registry) clearRecap(game *Game) {
	game.InRecap = false
	game.TurnLog = nil
	game.RecapDeadline = time.Time{}
	game.RecapReason = ""
	game.ScoresAtTurnStart = nil
	game.RoundScoresAtTurnStart = nil
}

func (r *Registry) finalizeRecap(gameID string, game *Game, now time.Time) confirmRecapResult {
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

// ReviseTurnOutcome updates Turn log rows during recap before confirm (ADR 0010).
//
//nolint:cyclop // validates each revision outcome and FFA guesser rules in one place
func (r *Registry) ReviseTurnOutcome(gameID, playerID string, revisions []turnLogRevisionCmd) (recapResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (recapResult, error) {
		if !game.InRecap {
			return recapResult{}, commandError{Code: "NOT_IN_RECAP"}
		}
		for _, rev := range revisions {
			if rev.Outcome != turnOutcomeGot && rev.Outcome != turnOutcomePenalty {
				return recapResult{}, commandError{Code: "INVALID_OUTCOME"}
			}
			idx := -1
			for i, row := range game.TurnLog {
				if row.EntryID == rev.EntryID {
					idx = i
					break
				}
			}
			if idx < 0 {
				return recapResult{}, commandError{Code: "ENTRY_NOT_FOUND"}
			}
			if game.TurnLog[idx].Outcome == turnOutcomeMissed {
				return recapResult{}, commandError{Code: "MISSED_NOT_EDITABLE"}
			}
			if rev.Outcome == turnOutcomeGot && game.PlayFormat == PlayFormatFreeForAll {
				if rev.GuesserID == "" || rev.GuesserID == game.DescriberID || game.playerByID(rev.GuesserID) == nil {
					return recapResult{}, commandError{Code: invalidCreditCode}
				}
				game.TurnLog[idx].GuesserID = rev.GuesserID
			}
			game.TurnLog[idx].Outcome = rev.Outcome
		}
		// Keep the live cumulative Scores in step with the revised log so the running
		// scoreboard matches the turn-score preview before confirm (final recompute on confirm).
		game.recomputeScoresFromLog()
		return recapResult{
			Boundary:       gotItEnterRecap,
			Reason:         game.RecapReason,
			Scores:         game.scoresWire(),
			HatSize:        len(game.Hat),
			Turn:           game.turnWire(),
			TurnScore:      game.turnScoreFromLog(),
			WordsReturning: game.wordsReturningFromLog(),
			RecapDeadline:  game.RecapDeadline.UnixMilli(),
			Log:            game.turnLogWire(),
		}, nil
	}, guardDescriberRecap(playerID))
}

// ConfirmTurnRecap finalizes Turn recap: recompute scores, merge Penalty hold, advance rotation.
func (r *Registry) ConfirmTurnRecap(gameID, playerID string) (confirmRecapResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (confirmRecapResult, error) {
		if !game.InRecap {
			return confirmRecapResult{}, commandError{Code: "NOT_IN_RECAP"}
		}
		now := r.now()
		r.recordProgressLocked(game)
		return r.finalizeRecap(gameID, game, now), nil
	}, guardDescriberRecap(playerID))
}

func guardDescriberRecap(playerID string) gameGuard {
	return func(game *Game) error {
		if game.Stage != StagePlay {
			return commandError{Code: "WRONG_STAGE"}
		}
		if !game.InRecap {
			return commandError{Code: "NOT_IN_RECAP"}
		}
		if playerID == "" || playerID != game.DescriberID {
			return commandError{Code: "NOT_DESCRIBER"}
		}
		return nil
	}
}

// recapTransition is a Turn recap event ready for hub fan-out.
type recapTransition struct {
	GameID      string
	DescriberID string
	Payload     map[string]any
}

// recapConfirmTransition is emitted after recap confirm.
type recapConfirmTransition struct {
	GameID  string
	Result  confirmRecapResult
	Payload map[string]any
}

// ExpireRecaps auto-confirms every recap whose deadline has lapsed.
func (r *Registry) ExpireRecaps(now time.Time) []recapConfirmTransition {
	r.mu.Lock()
	defer r.mu.Unlock()
	transitions := make([]recapConfirmTransition, 0)
	for _, game := range r.games {
		if game.Stage != StagePlay || !game.InRecap || game.RecapDeadline.IsZero() || !now.After(game.RecapDeadline) {
			continue
		}
		gameID := game.ID
		result := r.finalizeRecap(gameID, game, now)
		r.recordProgressLocked(game)
		transitions = append(transitions, recapConfirmTransition{
			GameID:  gameID,
			Result:  result,
			Payload: recapConfirmPayload(result),
		})
	}
	return transitions
}

func recapConfirmPayload(result confirmRecapResult) map[string]any {
	payload := map[string]any{
		"scores":  result.Scores,
		"hatSize": result.HatSize,
		"turn":    result.Turn,
	}
	if result.Scoreboard != nil {
		payload["scoreboard"] = result.Scoreboard
	}
	if result.Boundary == gotItRoundEnded {
		payload["round"] = result.Round
		payload["roundScores"] = result.RoundScores
		payload["intermissionDeadline"] = result.IntermissionDeadline
	}
	if result.Boundary == gotItFinished {
		payload["stage"] = StageFinished.String()
	}
	return payload
}

func buildTurnRecapPayload(game *Game, includeLogText bool) map[string]any {
	payload := map[string]any{
		"reason":         game.RecapReason,
		"turn":           game.turnWire(),
		"scores":         game.scoresWire(),
		"hatSize":        len(game.Hat),
		"turnScore":      game.turnScoreFromLog(),
		"wordsReturning": game.wordsReturningFromLog(),
		"recapDeadline":  game.RecapDeadline.UnixMilli(),
	}
	if includeLogText {
		payload["log"] = game.turnLogWire()
	}
	return payload
}
