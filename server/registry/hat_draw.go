package registry

import (
	"slices"
	"time"
)

// mergePenaltyHold moves held penalized Entries back into the Hat and reshuffles. The Hat order
// is an injected seam (Registry.shuffle), so the shuffle arrives as a parameter rather than being
// read off the store -- the same shape as dealAssignments and shuffledMemberOrder. The caller must
// hold the registry lock.
func (g *Game) mergePenaltyHold(shuffle func(n int, swap func(i, j int))) {
	if len(g.PenaltyHold) == 0 {
		return
	}
	g.Hat = append(g.Hat, g.PenaltyHold...)
	g.PenaltyHold = nil
	shuffleEntries(g.Hat, shuffle)
}

// drawEntry pops the next Entry from the Hat into the Describer's hand, or clears the hand when the
// Hat is empty. It stamps DrawnAt with the draw time so the in-hand interval can be measured at the
// outcome (fun-stats telemetry, issues 79, 80). The caller must hold the registry lock. Penalized
// Entries are held in PenaltyHold (outside the Hat) for the current Turn and carry no draw
// restriction on re-entry (ADR 0018), so any Entry in the Hat is drawable.
func (g *Game) drawEntry(now time.Time) {
	// Snapshot the outgoing Entry's final drawing point count (Picasso + Masterpiece, issue 85) before
	// the buffer is wiped — this is the "next Entry" boundary after a Got it / Penalty / discard / empty Hat.
	if g.CurrentEntry != nil {
		g.telemetry.captureDrawingPoints(
			g.Round, g.Round2Mode, g.CurrentEntry.Text, g.DescriberID, g.committedBufferPointCount(),
		)
	}
	// A fresh Entry starts on a blank canvas; clearing here covers Start (first draw), Got it (next
	// Entry), and the empty-Hat clear in one place — the buffer lifecycle rides the Entry's.
	g.clearStrokes()
	if len(g.Hat) == 0 {
		g.CurrentEntry = nil
		g.DrawnAt = time.Time{}
		return
	}
	entry := g.Hat[0]
	g.Hat = g.Hat[1:]
	g.CurrentEntry = &entry
	g.DrawnAt = now
}

// inHandMs is how long (server clock, ADR 0002) the current in-hand Entry has been in hand, for the
// fun-stats telemetry (issues 79, 80). Zero when DrawnAt is unset or the interval is non-positive.
func (g *Game) inHandMs(now time.Time) int64 {
	if g.DrawnAt.IsZero() {
		return 0
	}
	ms := now.Sub(g.DrawnAt).Milliseconds()
	if ms < 0 {
		return 0
	}
	return ms
}

// shuffleEntries randomizes Entry draw order in place under the injected shuffle.
func shuffleEntries(entries []HatEntry, shuffle func(n int, swap func(i, j int))) {
	if len(entries) <= 1 {
		return
	}
	shuffle(len(entries), func(i, j int) {
		entries[i], entries[j] = entries[j], entries[i]
	})
}

// refillHatFromSealed replaces the Hat with a fresh shuffled copy of the sealed pool. The caller
// must hold the registry lock.
func (g *Game) refillHatFromSealed(shuffle func(n int, swap func(i, j int))) {
	g.Hat = slices.Clone(g.SealedEntries)
	shuffleEntries(g.Hat, shuffle)
}
