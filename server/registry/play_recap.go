package registry

import (
	"maps"
	"time"
)

const (
	GotItEnterRecap gotItBoundary = iota + 10 // recap phase entered; confirm advances RecapPendingBoundary
)

// recapResult carries the outcome of entering or updating Turn recap.
type recapResult struct {
	Boundary       gotItBoundary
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
	Boundary             gotItBoundary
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

func (g *Game) turnWire() TurnWire {
	view := TurnWire{
		TeamID:      g.activeTeamID(),
		DescriberID: g.DescriberID,
		Phase:       g.Phase.String(),
	}
	switch g.Phase {
	case PhaseRecap:
		if !g.RecapDeadline.IsZero() {
			view.RecapDeadline = g.RecapDeadline.UnixMilli()
		}
	case PhaseInProgress:
		view.Deadline = g.Deadline.UnixMilli()
	case PhaseAwaitingStart:
		// A pending Round carry-over surfaces the leftover time so the awaitingStart splash can
		// tell players the resumed Turn will run only that long (issue 75, ADR 0016).
		if g.CarryRemaining > 0 {
			view.CarryRemainingMs = g.CarryRemaining.Milliseconds()
		}
	}
	return view
}

func (g *Game) snapshotTurnRecapSummary() *TurnRecapSummaryWire {
	if !g.inRecap() {
		return nil
	}
	return &TurnRecapSummaryWire{
		Reason:         g.RecapReason,
		TurnScore:      g.turnScoreFromLog(),
		WordsReturning: g.wordsReturningFromLog(),
	}
}

func (g *Game) recapDeadlineForSnapshot() int64 {
	if !g.inRecap() || g.RecapDeadline.IsZero() {
		return 0
	}
	return g.RecapDeadline.UnixMilli()
}

// The inHandMs argument is the interval the Entry spent in hand for this draw (fun-stats telemetry,
// issues 79, 80); it rides the log row so the confirm-time fold reads it against the confirmed
// outcome. It never reaches the wire (turnLogWire maps fields explicitly).
func (g *Game) appendTurnLogGot(guesserID string, inHandMs, remainingMs int64) {
	if g.CurrentEntry == nil {
		return
	}
	g.TurnLog = append(g.TurnLog, TurnLogEntry{
		EntryID:     g.CurrentEntry.ID,
		Text:        g.CurrentEntry.Text,
		Outcome:     TurnOutcomeGot,
		GuesserID:   guesserID,
		InHandMs:    inHandMs,
		RemainingMs: remainingMs,
	})
}

func (g *Game) appendTurnLogPenalty(inHandMs int64) {
	if g.CurrentEntry == nil {
		return
	}
	g.TurnLog = append(g.TurnLog, TurnLogEntry{
		EntryID:  g.CurrentEntry.ID,
		Text:     g.CurrentEntry.Text,
		Outcome:  turnOutcomePenalty,
		InHandMs: inHandMs,
	})
}

// appendTurnLogMissed records the in-hand Entry that was still in the Describer's hand at Turn
// timeout (issue 68). The row is editable in recap (unlike before): the Describer may mark it
// Got it / neutral / (Hard) Penalty. Left as missed, the Entry returns to the Hat on confirm.
func (g *Game) appendTurnLogMissed(entry HatEntry, inHandMs int64) {
	g.TurnLog = append(g.TurnLog, TurnLogEntry{
		EntryID:  entry.ID,
		Text:     entry.Text,
		Outcome:  turnOutcomeMissed,
		InHandMs: inHandMs,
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
		case TurnOutcomeGot:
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
		case turnOutcomeMissed, turnOutcomeNeutral:
		}
	}
	return score
}

func (g *Game) wordsReturningFromLog() int {
	count := 0
	for _, row := range g.TurnLog {
		switch row.Outcome {
		case turnOutcomePenalty, turnOutcomeMissed, turnOutcomeNeutral:
			count++
		}
	}
	return count
}

// turnLogWire maps each recap row to its wire view, field by field, so the server-internal
// InHandMs telemetry (issues 79, 80) never reaches the wire (ADR 0002).
func (g *Game) turnLogWire() []TurnLogEntryWire {
	out := make([]TurnLogEntryWire, 0, len(g.TurnLog))
	for _, row := range g.TurnLog {
		out = append(out, TurnLogEntryWire{
			EntryID:   row.EntryID,
			Text:      row.Text,
			Outcome:   row.Outcome,
			GuesserID: row.GuesserID,
		})
	}
	return out
}

func (g *Game) findSealedEntry(entryID string) HatEntry {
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
	return HatEntry{ID: entryID}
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
		case TurnOutcomeGot:
			if g.PlayFormat != PlayFormatFreeForAll {
				g.Scores[unit]++
				g.RoundScores[roundIdx][unit]++
			} else {
				g.Scores[describer] += 2
				g.RoundScores[roundIdx][describer] += 2
				if row.GuesserID != "" && row.GuesserID != describer && g.PlayerByID(row.GuesserID) != nil {
					g.Scores[row.GuesserID]++
					g.RoundScores[roundIdx][row.GuesserID]++
				}
			}
		case turnOutcomePenalty:
			g.Scores[unit]--
			g.RoundScores[roundIdx][unit]--
		case turnOutcomeMissed, turnOutcomeNeutral:
		}
	}
}

// returnNeutralEntriesToHat re-enters every neutral-outcome Entry into the Hat (issue 67): a
// neutralized Got it / Penalty is in no live pool that returns to the Hat, so confirm recovers it
// from the sealed copy. Runs before the Round-boundary Hat check so a neutral Entry keeps the Round
// alive. Penalized Entries carry no draw restriction (ADR 0018), so there is none to clear here.
func (g *Game) returnNeutralEntriesToHat() {
	for _, row := range g.TurnLog {
		if row.Outcome != turnOutcomeNeutral {
			continue
		}
		entry := g.findSealedEntry(row.EntryID)
		entry.Text = row.Text
		g.Hat = append(g.Hat, entry)
	}
}

// returnMissedEntriesToHat re-enters every missed-outcome Entry into the Hat (issue 68): the
// in-hand Entry at Turn timeout is no longer returned to the Hat eagerly, so a row still marked
// missed at confirm returns here (no steal). A missed row the Describer revised to Got it is
// scored instead and never reaches this pass.
func (g *Game) returnMissedEntriesToHat() {
	for _, row := range g.TurnLog {
		if row.Outcome != turnOutcomeMissed {
			continue
		}
		entry := g.findSealedEntry(row.EntryID)
		entry.Text = row.Text
		g.Hat = append(g.Hat, entry)
	}
}

// rebuildPenaltyHoldFromLog reconstructs the Penalty hold from the confirmed log so recap revisions
// settle which Entries are held; the hold merges back into the Hat unrestricted on Turn close
// (ADR 0018).
func (g *Game) rebuildPenaltyHoldFromLog() {
	g.PenaltyHold = nil
	for _, row := range g.TurnLog {
		if row.Outcome != turnOutcomePenalty {
			continue
		}
		held := g.findSealedEntry(row.EntryID)
		held.Text = row.Text
		g.PenaltyHold = append(g.PenaltyHold, held)
	}
}

// clearRecap wipes the recap bookkeeping on confirm. The caller must hold the registry lock.
func (g *Game) clearRecap() {
	g.RecapReason = ""
	g.RecapPendingBoundary = GotItContinue
	g.RecapDeadline = time.Time{}
	g.TurnLog = nil
	g.ScoresAtTurnStart = nil
	g.RoundScoresAtTurnStart = nil
}

// TurnRevision is one Describer edit to a Turn recap row (ADR 0010). It is the domain input to
// applyRevision; turnLogRevisionCmd (protocol.go) is its inbound JSON shape, mapped at the hub
// boundary. They were one struct until issue 89 split them; sharing it meant a wire command was
// the parameter type of a domain method.
type TurnRevision struct {
	EntryID   string
	Outcome   string
	GuesserID string
}

// applyRevision validates one recap revision and applies it to the matching Turn log row.
// Target outcomes are got | penalty | neutral. A missed row (the in-hand Entry at timeout, issue
// 68) is editable to any of these; only missed itself is never a revision target, so a row that
// stays missed returns to the Hat on confirm. Guesser credit rides a Got it only (FFA requires a
// valid Guesser); Penalty and neutral clear it (issue 67).
//
//nolint:cyclop // validates each revision's outcome and FFA guesser rules in one place
func (g *Game) applyRevision(rev TurnRevision) error {
	if rev.Outcome != TurnOutcomeGot && rev.Outcome != turnOutcomePenalty && rev.Outcome != turnOutcomeNeutral {
		return commandError{Code: "INVALID_OUTCOME"}
	}
	// Easy mode has no Penalty as a recap outcome (issue 69, ADR 0014): discards return to the Hat
	// live and leave no row, so a Penalty row can neither exist nor be assigned here.
	if rev.Outcome == turnOutcomePenalty && g.PenaltyMode == PenaltyModeEasy {
		return commandError{Code: "INVALID_OUTCOME"}
	}
	idx := -1
	for i, row := range g.TurnLog {
		if row.EntryID == rev.EntryID {
			idx = i
			break
		}
	}
	if idx < 0 {
		return commandError{Code: "ENTRY_NOT_FOUND"}
	}
	if rev.Outcome == TurnOutcomeGot && g.PlayFormat == PlayFormatFreeForAll {
		if rev.GuesserID == "" || rev.GuesserID == g.DescriberID || g.PlayerByID(rev.GuesserID) == nil {
			return commandError{Code: invalidCreditCode}
		}
		g.TurnLog[idx].GuesserID = rev.GuesserID
	}
	if rev.Outcome != TurnOutcomeGot {
		g.TurnLog[idx].GuesserID = "" // no credit on Penalty / neutral
	}
	g.TurnLog[idx].Outcome = rev.Outcome
	return nil
}

// ReviseTurnOutcome updates Turn log rows during recap before confirm (ADR 0010).
func (r *Registry) ReviseTurnOutcome(gameID, playerID string, revisions []TurnRevision) (recapResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (recapResult, error) {
		if !game.inRecap() {
			return recapResult{}, commandError{Code: "NOT_IN_RECAP"}
		}
		for _, rev := range revisions {
			if err := game.applyRevision(rev); err != nil {
				return recapResult{}, err
			}
		}
		// Keep the live cumulative Scores in step with the revised log so the running
		// scoreboard matches the turn-score preview before confirm (final recompute on confirm).
		game.recomputeScoresFromLog()
		return recapResult{
			Boundary:       GotItEnterRecap,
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
func (r *Registry) ConfirmTurnRecap(gameID, playerID string) (ConfirmRecapResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (ConfirmRecapResult, error) {
		if !game.inRecap() {
			return ConfirmRecapResult{}, commandError{Code: "NOT_IN_RECAP"}
		}
		now := r.now()
		r.recordProgressLocked(game)
		return r.confirmTurnClose(gameID, game, now), nil
	}, guardDescriberRecap(playerID))
}

func guardDescriberRecap(playerID string) gameGuard {
	return func(game *Game) error {
		if game.Stage != StagePlay {
			return commandError{Code: "WRONG_STAGE"}
		}
		if !game.inRecap() {
			return commandError{Code: "NOT_IN_RECAP"}
		}
		if playerID == "" || playerID != game.DescriberID {
			return commandError{Code: "NOT_DESCRIBER"}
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
		if game.Stage != StagePlay || !game.inRecap() || game.RecapDeadline.IsZero() || !now.After(game.RecapDeadline) {
			continue
		}
		gameID := game.ID
		result := r.confirmTurnClose(gameID, game, now)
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
	if result.Boundary == GotItRoundEnded {
		payload["round"] = result.Round
		payload["roundScores"] = result.RoundScores
		payload["intermissionDeadline"] = result.IntermissionDeadline
	}
	// A Round carry-over lands on the next Round's opening Turn directly (no intermission): the
	// same unit keeps describing, so the confirm event carries the new Round and its zeroed subtotal
	// and the awaitingStart Turn (with carryRemainingMs) rather than an intermission deadline (issue 75).
	if result.Boundary == GotItRoundCarry {
		payload["round"] = result.Round
		payload["roundScores"] = result.RoundScores
	}
	if result.Boundary == GotItFinished {
		payload["stage"] = StageFinished.String()
		if result.Stats != nil {
			payload["stats"] = result.Stats
		}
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
