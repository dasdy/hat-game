package main

import (
	"testing"
	"time"
)

const renamedTeamName = "Blues"

// place games at a precise point in time.
func withClock(now time.Time) *Registry {
	r := NewRegistry()
	r.now = func() time.Time { return now }
	return r
}
func joinPlayers(t *testing.T, reg *Registry, gameID string, names ...string) []joinResult {
	t.Helper()
	results := make([]joinResult, 0, len(names))
	for _, name := range names {
		result, err := reg.Join(gameID, name, "")
		if err != nil {
			t.Fatalf("join %q: %v", name, err)
		}
		results = append(results, result)
	}
	return results
}
func assignAllToTeams(t *testing.T, reg *Registry, gameID string, teamA, teamB string, players []joinResult) {
	t.Helper()
	for i, player := range players {
		teamID := teamA
		if i >= minPlayersPerTeam {
			teamID = teamB
		}
		if err := reg.PickTeam(gameID, player.Player.ID, teamID); err != nil {
			t.Fatalf("pick team for %q: %v", player.Player.Nickname, err)
		}
	}
}
func lockRosterOK(t *testing.T, reg *Registry, gameID string) {
	t.Helper()
	if _, _, err := reg.LockRoster(gameID); err != nil {
		t.Fatalf("LockRoster: %v", err)
	}
}

// Players, and the two Team IDs in TeamOrder order.
func reachPlay(t *testing.T, reg *Registry, entries ...string) (string, []joinResult, string, string) {
	t.Helper()
	game := reg.Create()
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	teamA, teamB := game.Teams[0].ID, game.Teams[1].ID
	assignAllToTeams(t, reg, game.ID, teamA, teamB, players)
	lockRosterOK(t, reg, game.ID)
	for _, text := range entries {
		if _, err := reg.SubmitEntry(game.ID, players[0].Player.ID, text); err != nil {
			t.Fatalf("SubmitEntry %q: %v", text, err)
		}
	}
	if _, err := reg.StartPlay(game.ID); err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	return game.ID, players, teamA, teamB
}

// Hat empties (no clock advance, so one Turn drains it), returning the round-boundary result.
func playRoundToBoundary(t *testing.T, reg *Registry, gameID string) gotItResult {
	t.Helper()
	describer := reg.Get(gameID).DescriberID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	for {
		res, err := reg.GotIt(gameID, describer)
		if err != nil {
			t.Fatalf("GotIt: %v", err)
		}
		if res.Boundary != boundaryContinue {
			return res
		}
	}
}
