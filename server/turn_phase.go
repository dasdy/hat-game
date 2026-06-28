package main

import "time"

// armAwaitingStart clears in-hand Entry and clock state and arms the awaitingStart phase.
// Describer selection is done by readyNextDescriber after rotation.
func (g *Game) armAwaitingStart() {
	g.Phase = PhaseAwaitingStart
	g.CurrentEntry = nil
	g.Deadline = time.Time{}
	g.clearStrokes()
}

// startTurnProgress begins the inProgress phase with a server-owned deadline.
func (g *Game) startTurnProgress(now time.Time) {
	g.Phase = PhaseInProgress
	g.Deadline = now.Add(g.TurnDuration)
	g.snapshotTurnBaselines()
}

// enterRecapPhase stops the Turn clock and enters recap until confirm (ADR 0010).
func (g *Game) enterRecapPhase(now time.Time, reason string, pending gotItBoundary) {
	g.Phase = PhaseRecap
	g.Deadline = time.Time{}
	g.CurrentEntry = nil
	g.clearStrokes()
	g.RecapReason = reason
	g.RecapPendingBoundary = pending
	g.RecapDeadline = now.Add(g.RecapDuration)
}
