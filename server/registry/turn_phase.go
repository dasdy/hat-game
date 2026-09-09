package registry

import "time"

// armAwaitingStart clears in-hand Entry and clock state and arms the awaitingStart phase.
// Describer selection is done by readyNextDescriber after rotation.
func (g *Game) armAwaitingStart() {
	g.Phase = PhaseAwaitingStart
	g.CurrentEntry = nil
	g.Deadline = time.Time{}
	g.clearStrokes()
}

// startTurnProgress begins the inProgress phase with a server-owned deadline. A carry-over Turn
// (issue 75, ADR 0016) runs for the leftover time the unit carried across the Round boundary
// instead of the full TurnDuration; the carry is consumed here so the following Turn is full again.
func (g *Game) startTurnProgress(now time.Time) {
	g.Phase = PhaseInProgress
	duration := g.TurnDuration
	if g.CarryRemaining > 0 {
		duration = g.CarryRemaining
		g.CarryRemaining = 0
	}
	g.Deadline = now.Add(duration)
	g.snapshotTurnBaselines()
}

// enterRecapPhase stops the Turn clock and enters recap until confirm (ADR 0010). When the Turn
// emptied the Hat while the clock was still running (reason hatEmpty), it captures the leftover
// time so a Round carry-over can resume the same unit with only that time (issue 75, ADR 0016); a
// timeout leaves no leftover. The confirm path keeps this value only if it settles on a carry-over.
func (g *Game) enterRecapPhase(now time.Time, reason string, pending gotItBoundary) {
	g.Phase = PhaseRecap
	if reason == recapReasonHatEmpty {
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
	g.clearStrokes()
	g.RecapReason = reason
	g.RecapPendingBoundary = pending
	g.RecapDeadline = now.Add(g.RecapDuration)
}
