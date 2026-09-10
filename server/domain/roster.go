// Roster and seat state: who is in the Game, which Team they are on, and whether their seat is
// live. Membership is deliberately independent of connection -- a held (disconnected) seat keeps
// its identity, Team, Score and place in the rotation until the grace window hands it off, which
// is what makes reconnect and Host transfer possible (ADR 0002, issue 02).
//
// Also home to HandoffSafe (ADR 0007): whether a shared device may switch Active Player right now.

package domain

import "time"

// PlayerByID returns the Player with the given ID, or nil.
func (g *Game) PlayerByID(id string) *Player {
	for _, p := range g.Players {
		if p.ID == id {
			return p
		}
	}
	return nil
}

// Disconnect marks a seat dropped and timestamps it, opening the grace window SweepGrace and
// HandoffSafe measure from.
func (p *Player) Disconnect(now time.Time) {
	p.Connected = false
	p.DisconnectedAt = now
}

// Reconnect marks a held seat live again and clears the grace timestamp. It does not touch the
// Host title: a Host who returns after the window already lost it to SweepGrace.
func (p *Player) Reconnect() {
	p.Connected = true
	p.DisconnectedAt = time.Time{}
}

// RecordProgress bumps the no-progress clock the in-play reaper reads. Gameplay progress paths
// call it on turn started, Entry guessed, turn ended, and round advanced so the reaper only fires
// on a genuinely stalled Game.
func (g *Game) RecordProgress(now time.Time) {
	g.LastProgressAt = now
}

// TeamByID returns the Team with the given ID, or nil.
func (g *Game) TeamByID(id string) *Team {
	for i := range g.Teams {
		if g.Teams[i].ID == id {
			return &g.Teams[i]
		}
	}
	return nil
}

// TeamPlayerCount returns how many roster seats belong to teamID.
func (g *Game) TeamPlayerCount(teamID string) int {
	count := 0
	for _, player := range g.Players {
		if player.TeamID == teamID {
			count++
		}
	}
	return count
}

// PlayerByToken returns the Player holding the given rejoin token, or nil.
func (g *Game) PlayerByToken(token string) *Player {
	for _, p := range g.Players {
		if p.RejoinToken == token {
			return p
		}
	}
	return nil
}

// PlayerByClientKey returns the Player a browser created with the given client key, or nil. It
// backs the first-join-race dedupe (issue 19): a fresh join carrying a known client key reclaims
// that seat rather than creating a duplicate. An empty key never matches (added shared-device
// seats carry none).
func (g *Game) PlayerByClientKey(clientKey string) *Player {
	if clientKey == "" {
		return nil
	}
	for _, p := range g.Players {
		if p.ClientKey == clientKey {
			return p
		}
	}
	return nil
}

// FirstConnectedPlayer returns the earliest-joined Player with a live connection, or nil when
// every seat is currently held-but-disconnected.
func (g *Game) FirstConnectedPlayer() *Player {
	for _, p := range g.Players {
		if p.Connected {
			return p
		}
	}
	return nil
}

// teamMembers returns the active roster seats on a Team, in roster (join) order. Membership is
// independent of connection: a held (disconnected) seat keeps its place in the rotation.
func (g *Game) teamMembers(teamID string) []*Player {
	members := make([]*Player, 0)
	for _, player := range g.Players {
		if player.TeamID == teamID {
			members = append(members, player)
		}
	}
	return members
}

// HandoffSafe reports whether the Game is at a neutral point where the Active Player may switch
// on a shared device (issue 10). Mid-Turn and other in-flow states reject activatePlayer.
func HandoffSafe(game *Game) bool {
	if game == nil {
		return false
	}
	switch game.Stage {
	case StageConfiguration, StageFinished:
		return true
	case StageSubmission:
		return true
	case StagePlay:
		if !game.IntermissionUntil.IsZero() {
			return true
		}
		return game.Phase != PhaseInProgress
	default:
		return false
	}
}
