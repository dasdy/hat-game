// Turn recap: the provisional Turn log and its scoring authority (ADR 0010).
// Owns: the per-Entry log builders, the Describer's revisions, and the pure recompute passes
// that turn a (possibly revised) log back into Scores, the Hat and the Penalty hold on confirm.
// Mirrors web/src/local/engine/recap.ts -- both engines must stay in parity on recap scoring and
// Hat effects (issue 76).
//
// Live Got it and Penalty during play stay provisional until confirm; recap is the authority.
// The backstop differs by engine: online auto-confirms on a server recap timeout (the Registry
// owns that clock), while local relies on the no-progress reaper alone (ADR 0006).

package domain

import (
	"maps"
	"time"
)

const (
	GotItEnterRecap GotItBoundary = iota + 10 // recap phase entered; confirm advances RecapPendingBoundary
)

// InRecap reports whether the Turn is in the recap confirmation phase.
func (g *Game) InRecap() bool { return g.Phase == PhaseRecap }

// AppendTurnLogGot records the in-hand Entry as guessed on the provisional Turn log.
//
// The inHandMs argument is the interval the Entry spent in hand for this draw (fun-stats telemetry,
// issues 79, 80); it rides the log row so the confirm-time fold reads it against the confirmed
// outcome. It never reaches the wire (turnLogWire maps fields explicitly).
func (g *Game) AppendTurnLogGot(guesserID string, inHandMs, remainingMs int64) {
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

func (g *Game) AppendTurnLogPenalty(inHandMs int64) {
	if g.CurrentEntry == nil {
		return
	}
	g.TurnLog = append(g.TurnLog, TurnLogEntry{
		EntryID:  g.CurrentEntry.ID,
		Text:     g.CurrentEntry.Text,
		Outcome:  TurnOutcomePenalty,
		InHandMs: inHandMs,
	})
}

// AppendTurnLogMissed records the in-hand Entry that was still in the Describer's hand at Turn
// timeout (issue 68). The row is editable in recap (unlike before): the Describer may mark it
// Got it / neutral / (Hard) Penalty. Left as missed, the Entry returns to the Hat on confirm.
func (g *Game) AppendTurnLogMissed(entry HatEntry, inHandMs int64) {
	g.TurnLog = append(g.TurnLog, TurnLogEntry{
		EntryID:  entry.ID,
		Text:     entry.Text,
		Outcome:  TurnOutcomeMissed,
		InHandMs: inHandMs,
	})
}

func (g *Game) snapshotTurnBaselines() {
	g.ScoresAtTurnStart = g.ScoresCopy()
	if g.Round >= 1 && len(g.RoundScores) >= g.Round {
		g.RoundScoresAtTurnStart = maps.Clone(g.RoundScores[g.Round-1])
	} else {
		g.RoundScoresAtTurnStart = g.ZeroScores()
	}
	g.TurnLog = nil
}

func (g *Game) TurnScoreFromLog() int {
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
		case TurnOutcomePenalty:
			score--
		case TurnOutcomeMissed, TurnOutcomeNeutral:
		}
	}
	return score
}

func (g *Game) WordsReturningFromLog() int {
	count := 0
	for _, row := range g.TurnLog {
		switch row.Outcome {
		case TurnOutcomePenalty, TurnOutcomeMissed, TurnOutcomeNeutral:
			count++
		}
	}
	return count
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

func (g *Game) RecomputeScoresFromLog() {
	if g.ScoresAtTurnStart == nil {
		return
	}
	maps.Copy(g.Scores, g.ScoresAtTurnStart)
	roundIdx := g.Round - 1
	g.RoundScores[roundIdx] = maps.Clone(g.RoundScoresAtTurnStart)
	describer := g.DescriberID
	unit := g.ActiveTeamID()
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
		case TurnOutcomePenalty:
			g.Scores[unit]--
			g.RoundScores[roundIdx][unit]--
		case TurnOutcomeMissed, TurnOutcomeNeutral:
		}
	}
}

// ReturnNeutralEntriesToHat re-enters every neutral-outcome Entry into the Hat (issue 67): a
// neutralized Got it / Penalty is in no live pool that returns to the Hat, so confirm recovers it
// from the sealed copy. Runs before the Round-boundary Hat check so a neutral Entry keeps the Round
// alive. Penalized Entries carry no draw restriction (ADR 0018), so there is none to clear here.
func (g *Game) ReturnNeutralEntriesToHat() {
	for _, row := range g.TurnLog {
		if row.Outcome != TurnOutcomeNeutral {
			continue
		}
		entry := g.findSealedEntry(row.EntryID)
		entry.Text = row.Text
		g.Hat = append(g.Hat, entry)
	}
}

// ReturnMissedEntriesToHat re-enters every missed-outcome Entry into the Hat (issue 68): the
// in-hand Entry at Turn timeout is no longer returned to the Hat eagerly, so a row still marked
// missed at confirm returns here (no steal). A missed row the Describer revised to Got it is
// scored instead and never reaches this pass.
func (g *Game) ReturnMissedEntriesToHat() {
	for _, row := range g.TurnLog {
		if row.Outcome != TurnOutcomeMissed {
			continue
		}
		entry := g.findSealedEntry(row.EntryID)
		entry.Text = row.Text
		g.Hat = append(g.Hat, entry)
	}
}

// RebuildPenaltyHoldFromLog reconstructs the Penalty hold from the confirmed log so recap revisions
// settle which Entries are held; the hold merges back into the Hat unrestricted on Turn close
// (ADR 0018).
func (g *Game) RebuildPenaltyHoldFromLog() {
	g.PenaltyHold = nil
	for _, row := range g.TurnLog {
		if row.Outcome != TurnOutcomePenalty {
			continue
		}
		held := g.findSealedEntry(row.EntryID)
		held.Text = row.Text
		g.PenaltyHold = append(g.PenaltyHold, held)
	}
}

// ClearRecap wipes the recap bookkeeping on confirm.
func (g *Game) ClearRecap() {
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

// ApplyRevision validates one recap revision and applies it to the matching Turn log row.
// Target outcomes are got | penalty | neutral. A missed row (the in-hand Entry at timeout, issue
// 68) is editable to any of these; only missed itself is never a revision target, so a row that
// stays missed returns to the Hat on confirm. Guesser credit rides a Got it only (FFA requires a
// valid Guesser); Penalty and neutral clear it (issue 67).
//
//nolint:cyclop // validates each revision's outcome and FFA guesser rules in one place
func (g *Game) ApplyRevision(rev TurnRevision) error {
	if rev.Outcome != TurnOutcomeGot && rev.Outcome != TurnOutcomePenalty && rev.Outcome != TurnOutcomeNeutral {
		return CommandError{Code: "INVALID_OUTCOME"}
	}
	// Easy mode has no Penalty as a recap outcome (issue 69, ADR 0014): discards return to the Hat
	// live and leave no row, so a Penalty row can neither exist nor be assigned here.
	if rev.Outcome == TurnOutcomePenalty && g.PenaltyMode == PenaltyModeEasy {
		return CommandError{Code: "INVALID_OUTCOME"}
	}
	idx := -1
	for i, row := range g.TurnLog {
		if row.EntryID == rev.EntryID {
			idx = i
			break
		}
	}
	if idx < 0 {
		return CommandError{Code: "ENTRY_NOT_FOUND"}
	}
	if rev.Outcome == TurnOutcomeGot && g.PlayFormat == PlayFormatFreeForAll {
		if rev.GuesserID == "" || rev.GuesserID == g.DescriberID || g.PlayerByID(rev.GuesserID) == nil {
			return CommandError{Code: InvalidCreditCode}
		}
		g.TurnLog[idx].GuesserID = rev.GuesserID
	}
	if rev.Outcome != TurnOutcomeGot {
		g.TurnLog[idx].GuesserID = "" // no credit on Penalty / neutral
	}
	g.TurnLog[idx].Outcome = rev.Outcome
	return nil
}

// ApplyRevisions applies a batch of recap revisions atomically (mirrors web applyRevisions).
// The Turn log is copied first; on any validation error the original log is restored unchanged.
func (g *Game) ApplyRevisions(revs []TurnRevision) error {
	orig := g.TurnLog
	g.TurnLog = append([]TurnLogEntry(nil), orig...)
	for _, rev := range revs {
		if err := g.ApplyRevision(rev); err != nil {
			g.TurnLog = orig
			return err
		}
	}
	return nil
}

// RecapBoundaryFromHat classifies what confirm does next from the settled Hat, after every recap
// return has run and the Penalty hold has merged: the Round continues while any Entry remains to
// draw, else the Game finishes on the final Round or a scoreboard intermission precedes the next.
// It supersedes the predicted RecapPendingBoundary so a recap edit that empties or refills the Hat
// (issue 67 neutral, issue 68 missed-to-Got-it) lands on the right boundary.
func RecapBoundaryFromHat(game *Game) GotItBoundary {
	switch {
	case len(game.Hat) > 0:
		return GotItContinue
	case game.Round >= TotalRounds:
		return GotItFinished
	default:
		return GotItRoundEnded
	}
}
