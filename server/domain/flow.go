// Turn and Game transitions (ADR 0010, 0016).
// Owns: the explicit Turn lifecycle phases (awaitingStart → inProgress → recap), the Round
// carry-over capture at recap entry, the boundary classification a scored Entry produces, and
// the advance into Finished. Mirrors web/src/local/engine/flow.ts.

package domain

import "time"

// ArmAwaitingStart clears in-hand Entry and clock state and arms the awaitingStart phase.
// Describer selection is done by ReadyNextDescriber after rotation.
func (g *Game) ArmAwaitingStart() {
	g.Phase = PhaseAwaitingStart
	g.CurrentEntry = nil
	g.Deadline = time.Time{}
	g.ClearStrokes()
}

// StartTurnProgress begins the inProgress phase with a server-owned deadline. A carry-over Turn
// (issue 75, ADR 0016) runs for the leftover time the unit carried across the Round boundary
// instead of the current Round's full Turn duration (issue 85): the leftover is never re-armed
// from the new Round's length. The carry is consumed here so the following Turn is full again.
func (g *Game) StartTurnProgress(now time.Time) {
	g.Phase = PhaseInProgress
	duration := g.TurnDurations.ForRound(g.Round)
	if g.CarryRemaining > 0 {
		duration = g.CarryRemaining
		g.CarryRemaining = 0
	}
	g.Deadline = now.Add(duration)
	g.snapshotTurnBaselines()
}

// EnterRecapPhase stops the Turn clock and enters recap until confirm (ADR 0010). When the Turn
// emptied the Hat while the clock was still running (reason hatEmpty), it captures the leftover
// time so a Round carry-over can resume the same unit with only that time (issue 75, ADR 0016); a
// timeout leaves no leftover. The confirm path keeps this value only if it settles on a carry-over.
func (g *Game) EnterRecapPhase(now time.Time, reason string, pending GotItBoundary) {
	g.Phase = PhaseRecap
	if reason == RecapReasonHatEmpty {
		g.CarryRemaining = max(g.Deadline.Sub(now), 0)
	} else {
		g.CarryRemaining = 0
	}
	g.Deadline = time.Time{}
	// Snapshot the word still in hand at Turn end (Picasso + Masterpiece point count, issue 85) before
	// the buffer is wiped and CurrentEntry cleared — captures a timed-out drawing that no later drawEntry sees.
	if g.CurrentEntry != nil {
		g.telemetry.captureDrawingPoints(
			g.Round, g.Round2Mode, g.CurrentEntry.Text, g.DescriberID, g.committedBufferPointCount(),
		)
	}
	g.CurrentEntry = nil
	g.ClearStrokes()
	g.RecapReason = reason
	g.RecapPendingBoundary = pending
	g.RecapDeadline = now.Add(g.RecapDuration)
}

// InTurnProgress reports whether the Turn clock is running and an Entry may be in hand.
func (g *Game) InTurnProgress() bool { return g.Phase == PhaseInProgress }

// GotItBoundary classifies what a scored Entry did to the game beyond continuing the Turn.
type GotItBoundary int

const (
	GotItContinue   GotItBoundary = iota // the Turn continues; the next Entry is in the Describer's hand
	GotItTurnEnded                       // the Hat is empty but Penalty hold remains; the Turn ends immediately
	GotItRoundEnded                      // the Hat emptied; a scoreboard intermission precedes the next Round
	GotItFinished                        // the Hat emptied on the final Round; the Game is over
	// GotItRoundCarry: the Hat emptied mid-Turn; the same unit carries its leftover time into the
	// next Round (issue 75, ADR 0016).
	GotItRoundCarry
)

// String names the boundary for logs and test diagnostics. Snake-case names, not the raw
// iota, so a boundary reads the same in a slog line as in a failure message.
func (b GotItBoundary) String() string {
	switch b {
	case GotItContinue:
		return "continue"
	case GotItTurnEnded:
		return "turn_ended"
	case GotItRoundEnded:
		return "round_ended"
	case GotItRoundCarry:
		return "round_carry"
	case GotItFinished:
		return "finished"
	case GotItEnterRecap:
		return "enter_recap"
	default:
		return "unknown"
	}
}

// Finish advances the Game to Finished. Pointers are left as-is; the final scoreboard reads from
// the cumulative Scores and per-Round subtotals.
func (g *Game) Finish(now time.Time) {
	g.Stage = StageFinished
	g.FinishedAt = now
	g.Phase = PhaseAwaitingStart
	g.CurrentEntry = nil
	g.DescriberID = ""
	g.Deadline = time.Time{}
	g.IntermissionUntil = time.Time{}
	g.ClearStrokes()
}
