// Scoring rules for a guessed or penalized Entry (ADR 0008, 0009).
// Owns: the point values and how a correct guess credits the scoreboard, both cumulative and
// per-Round. Teams credits the active Team +1; Free-for-all credits the Describer +2 and the
// Guesser +1 (ADR 0008). Mirrors web/src/local/engine/scoring.ts -- the point values are a
// parity surface, so the two engines must change together (issue 65).

package domain

import "maps"

// ScoresCopy returns a copy of the Score map so callers can fan it out after releasing the
// registry lock without racing a concurrent mutation. It is not a wire view -- the Score map goes
// on the wire as-is, with no JSON-tagged type of its own -- so it keeps the Game receiver the
// wire_views.go projections gave up.
func (g *Game) ScoresCopy() map[string]int {
	out := make(map[string]int, len(g.Scores))
	maps.Copy(out, g.Scores)
	return out
}

// RoundScoresCopy returns a deep copy of the per-Round subtotals so callers can fan it out after
// releasing the registry lock without racing a concurrent mutation.
func (g *Game) RoundScoresCopy() []map[string]int {
	out := make([]map[string]int, len(g.RoundScores))
	for i, round := range g.RoundScores {
		out[i] = maps.Clone(round)
	}
	return out
}

// CreditEntry awards the points for a guessed Entry to the cumulative Scores and the current
// Round's subtotal. Teams: +1 to the active Team (guesserID ignored). Free-for-all (ADR 0008,
// issue 17): +2 to the Describer and +1 to the credited Guesser, who must be another Player — the
// Describer bonus avoids perpetual ties in two-Player games.
//
// These point values are mirrored by the local engine's SCORING constants in
// web/src/local/engine/scoring.ts; the two engines must stay in sync (see issue 65).
func (g *Game) CreditEntry(describerID, guesserID string) error {
	round := g.RoundScores[g.Round-1]
	if g.PlayFormat != PlayFormatFreeForAll {
		unit := g.ActiveTeamID()
		g.Scores[unit]++
		round[unit]++
		return nil
	}
	if guesserID == "" || guesserID == describerID || g.PlayerByID(guesserID) == nil {
		return CommandError{Code: InvalidCreditCode}
	}
	g.Scores[describerID] += 2
	g.Scores[guesserID]++
	round[describerID] += 2
	round[guesserID]++
	return nil
}

// DebitPenalty applies −1 to the active scoring unit for a Penalty (ADR 0009, issue 37). Teams:
// the active Team; Free-for-all: the active Describer.
func (g *Game) DebitPenalty() {
	unit := g.ActiveTeamID()
	g.Scores[unit]--
	g.RoundScores[g.Round-1][unit]--
}
