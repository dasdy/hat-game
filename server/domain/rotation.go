// Turn rotation and Describer selection (ADR 0008, 0015).
// Owns: the ordered rotation units (Teams vs Free-for-all), which unit is active, which member
// describes next, and advancing the rotation pointer at Turn end. Teams cycles members
// round-robin via TeamTurns; Free-for-all treats each Player as their own unit. ZeroScores seeds
// a per-Round score bucket. Mirrors web/src/local/engine/rotation.ts.
//
// The order is shuffled once at Play start and frozen for the Game (ADR 0015). The shuffle is an
// injected parameter, not a field, so the core stays deterministic and tests can pin a known
// permutation.

package domain

// rotationUnitIDs lists the Turn-rotation units for the current Play format: one ID per Team in
// roster order (Teams) or one per Player in join order (Free-for-all, where each unit ID is a
// Player ID, ADR 0008). The result drives ActiveTeamIdx and keys Scores and the per-Round subtotals.
func (g *Game) rotationUnitIDs() []string {
	if g.PlayFormat == PlayFormatFreeForAll {
		ids := make([]string, 0, len(g.Players))
		for _, player := range g.Players {
			ids = append(ids, player.ID)
		}
		return ids
	}
	ids := make([]string, 0, len(g.Teams))
	for _, team := range g.Teams {
		ids = append(ids, team.ID)
	}
	return ids
}

// ShuffledRotationOrder is the round-robin order of rotation units, shuffled once at Play start
// and then frozen for the Game (issue 71, ADR 0015). The shuffle is injected so the core stays
// deterministic and tests can pin a known permutation.
func (g *Game) ShuffledRotationOrder(shuffle func(n int, swap func(i, j int))) []string {
	order := g.rotationUnitIDs()
	shuffle(len(order), func(i, j int) { order[i], order[j] = order[j], order[i] })
	return order
}

// ShuffledMemberOrder freezes each Team's Describer rotation order for the whole Game (issue 71,
// ADR 0015). It starts from teamMembers (roster order) and applies the injected shuffle per Team,
// so the role no longer always opens with the first-joined seat. Returns nil in Free-for-all,
// where the rotation unit is itself the Describer and there is no within-unit order.
func (g *Game) ShuffledMemberOrder(shuffle func(n int, swap func(i, j int))) map[string][]string {
	if g.PlayFormat == PlayFormatFreeForAll {
		return nil
	}
	order := make(map[string][]string, len(g.Teams))
	for _, team := range g.Teams {
		members := g.teamMembers(team.ID)
		ids := make([]string, len(members))
		for i, member := range members {
			ids[i] = member.ID
		}
		shuffle(len(ids), func(i, j int) { ids[i], ids[j] = ids[j], ids[i] })
		order[team.ID] = ids
	}
	return order
}

// ReadyNextDescriber arms the active unit's next Turn and clears the clock and in-hand Entry so the
// Turn waits for Start. In Teams it picks the Describer for this Team's current Turn — the
// TeamTurns-th entry in the Team's frozen MemberOrder (shuffled once at StartPlay, issue 71), so
// the role rotates across Turns; a Team with no members yields a held Turn (DescriberID ""), which
// simply waits (CLAUDE.md) until the no-progress reaper backstops it. In Free-for-all the active
// unit is the Player, so that Player is the Describer (issue 17).
func (g *Game) ReadyNextDescriber() {
	g.ArmAwaitingStart()
	if g.PlayFormat == PlayFormatFreeForAll {
		g.DescriberID = g.ActiveTeamID()
		return
	}
	teamID := g.ActiveTeamID()
	order := g.MemberOrder[teamID]
	if len(order) == 0 {
		g.DescriberID = ""
		return
	}
	g.DescriberID = order[g.TeamTurns[teamID]%len(order)]
}

// EndTurn closes the current Turn and advances the rotation: the Team's Turn count ticks (so its
// Describer rotates next time), the next Team in TeamOrder comes up, and its Turn is armed
// awaiting Start. It does not refill the Hat — the empty-Hat round boundary is issue 06.
// The caller must merge PenaltyHold first via mergePenaltyHold when the Turn was active.
func (g *Game) EndTurn() {
	g.TeamTurns[g.ActiveTeamID()]++
	g.ActiveTeamIdx = (g.ActiveTeamIdx + 1) % len(g.TeamOrder)
	g.ReadyNextDescriber()
}

// ZeroScores returns a fresh Team-ID→0 map sized to the roster, used to seed a Round's subtotal.
func (g *Game) ZeroScores() map[string]int {
	out := make(map[string]int, len(g.TeamOrder))
	for _, teamID := range g.TeamOrder {
		out[teamID] = 0
	}
	return out
}

// ActiveTeamID returns the Team ID whose Turn is current, or "" before Play.
func (g *Game) ActiveTeamID() string {
	if len(g.TeamOrder) == 0 {
		return ""
	}
	return g.TeamOrder[g.ActiveTeamIdx]
}
