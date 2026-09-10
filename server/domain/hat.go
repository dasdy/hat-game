// Hat pool management (ADR 0009, 0018).
// Owns: drawing the next Entry into the Describer's hand and merging the Penalty hold back into
// the Hat once a Turn closes. A penalized Entry sits in the hold (outside the Hat) for the
// current Turn and re-enters unrestricted (ADR 0018), so any Entry in the Hat is drawable --
// there is no per-Entry draw restriction. Mirrors web/src/local/engine/hat.ts.

package domain

import (
	"slices"
	"time"
)

// MergePenaltyHold moves held penalized Entries back into the Hat and reshuffles. The Hat order
// is an injected seam (Registry.shuffle), so the shuffle arrives as a parameter rather than being
// read off the store -- the same shape as dealAssignments and shuffledMemberOrder. The caller must
// hold the registry lock.
func (g *Game) MergePenaltyHold(shuffle func(n int, swap func(i, j int))) {
	if len(g.PenaltyHold) == 0 {
		return
	}
	g.Hat = append(g.Hat, g.PenaltyHold...)
	g.PenaltyHold = nil
	ShuffleEntries(g.Hat, shuffle)
}

// DrawEntry pops the next Entry from the Hat into the Describer's hand, or clears the hand when the
// Hat is empty. It stamps DrawnAt with the draw time so the in-hand interval can be measured at the
// outcome (fun-stats telemetry, issues 79, 80). Penalized
// Entries are held in PenaltyHold (outside the Hat) for the current Turn and carry no draw
// restriction on re-entry (ADR 0018), so any Entry in the Hat is drawable.
func (g *Game) DrawEntry(now time.Time) {
	// Snapshot the outgoing Entry's final drawing point count (Picasso + Masterpiece, issue 85) before
	// the buffer is wiped — this is the "next Entry" boundary after a Got it / Penalty / discard / empty Hat.
	if g.CurrentEntry != nil {
		g.telemetry.captureDrawingPoints(
			g.Round, g.Round2Mode, g.CurrentEntry.Text, g.DescriberID, g.committedBufferPointCount(),
		)
	}
	// A fresh Entry starts on a blank canvas; clearing here covers Start (first draw), Got it (next
	// Entry), and the empty-Hat clear in one place — the buffer lifecycle rides the Entry's.
	g.ClearStrokes()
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

// InHandMs is how long (server clock, ADR 0002) the current in-hand Entry has been in hand, for the
// fun-stats telemetry (issues 79, 80). Zero when DrawnAt is unset or the interval is non-positive.
func (g *Game) InHandMs(now time.Time) int64 {
	if g.DrawnAt.IsZero() {
		return 0
	}
	ms := now.Sub(g.DrawnAt).Milliseconds()
	if ms < 0 {
		return 0
	}
	return ms
}

// ShuffleEntries randomizes Entry draw order in place under the injected shuffle.
func ShuffleEntries(entries []HatEntry, shuffle func(n int, swap func(i, j int))) {
	if len(entries) <= 1 {
		return
	}
	shuffle(len(entries), func(i, j int) {
		entries[i], entries[j] = entries[j], entries[i]
	})
}

// RefillHatFromSealed replaces the Hat with a fresh shuffled copy of the sealed pool.
func (g *Game) RefillHatFromSealed(shuffle func(n int, swap func(i, j int))) {
	g.Hat = slices.Clone(g.SealedEntries)
	ShuffleEntries(g.Hat, shuffle)
}
