package main

import "slices"

// mergePenaltyHold moves held penalized Entries back into the Hat and reshuffles. The caller
// must hold the registry lock.
func (r *Registry) mergePenaltyHold(game *Game) {
	if len(game.PenaltyHold) == 0 {
		return
	}
	game.Hat = append(game.Hat, game.PenaltyHold...)
	game.PenaltyHold = nil
	r.shuffleHat(game.Hat)
}

// entryDrawable reports whether the active scoring unit may draw e (ADR 0009).
func (g *Game) entryDrawable(e hatEntry) bool {
	if e.RestrictedFromUnitID == "" {
		return true
	}
	return e.RestrictedFromUnitID != g.activeTeamID()
}

// nextDrawableHatIndex returns the index of the first drawable Entry in the Hat, or -1.
func (g *Game) nextDrawableHatIndex() int {
	for i, entry := range g.Hat {
		if g.entryDrawable(entry) {
			return i
		}
	}
	return -1
}

// hatDrawableEmpty reports whether the active unit has no drawable Entry left in the Hat.
func (g *Game) hatDrawableEmpty() bool {
	return g.nextDrawableHatIndex() < 0
}

// drawEntry pops the next drawable Entry from the Hat into the Describer's hand, or clears the
// hand when the Hat is empty or every remaining Entry is restricted for the active unit. The
// caller must hold the registry lock.
func (g *Game) drawEntry() {
	// A fresh Entry starts on a blank canvas; clearing here covers Start (first draw), Got it (next
	// Entry), and the empty-Hat clear in one place — the buffer lifecycle rides the Entry's.
	g.clearStrokes()
	idx := g.nextDrawableHatIndex()
	if idx < 0 {
		g.CurrentEntry = nil
		return
	}
	entry := g.Hat[idx]
	g.Hat = append(g.Hat[:idx], g.Hat[idx+1:]...)
	g.CurrentEntry = &entry
}

// shuffleHat randomizes Entry draw order in place. The caller must hold the registry lock.
func (r *Registry) shuffleHat(entries []hatEntry) {
	if len(entries) <= 1 {
		return
	}
	r.shuffle(len(entries), func(i, j int) {
		entries[i], entries[j] = entries[j], entries[i]
	})
}

// refillHatFromSealed replaces the Hat with a fresh shuffled copy of the sealed pool.
func (r *Registry) refillHatFromSealed(game *Game) {
	game.Hat = slices.Clone(game.SealedEntries)
	r.shuffleHat(game.Hat)
}
