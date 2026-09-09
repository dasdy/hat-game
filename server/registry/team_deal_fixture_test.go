package registry

import (
	"encoding/json"
	"fmt"
	"os"
	"testing"
)

// teamDealFixturePath is the shared fixture, relative to the server package directory. The client
// mirror (web/src/local/engine/teamDeal.test.ts) reads the same file and replays every case
// through the Local engine's deal, so the two engines cannot drift into different splits.
const teamDealFixturePath = "../../testdata/team_deal_cases.json"

type teamDealCase struct {
	Name        string `json:"name"`
	PlayerCount int    `json:"playerCount"`
	TeamCount   int    `json:"teamCount"`
	// Teams lists, per Team in roster order, the indices of the Players dealt onto it.
	Teams [][]int `json:"teams"`
}

type teamDealFixture struct {
	Cases []teamDealCase `json:"cases"`
}

func loadTeamDealFixture(t *testing.T) teamDealFixture {
	t.Helper()
	raw, err := os.ReadFile(teamDealFixturePath)
	if err != nil {
		t.Fatalf("read fixture: %v", err)
	}
	var fixture teamDealFixture
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatalf("parse fixture: %v", err)
	}
	if len(fixture.Cases) == 0 {
		t.Fatal("fixture has no cases")
	}
	return fixture
}

// gameFromTeamDealCase builds a Configuration-stage Teams Game with the case's roster shape.
// Player and Team IDs are their roster index, so the fixture's index-based expectations read
// directly off the dealt TeamIDs.
func gameFromTeamDealCase(dealCase teamDealCase) *Game {
	game := &Game{Stage: StageConfiguration, PlayFormat: PlayFormatTeams}
	for i := range dealCase.TeamCount {
		game.Teams = append(game.Teams, Team{ID: fmt.Sprintf("t%d", i), Name: fmt.Sprintf("Team %d", i+1)})
	}
	for i := range dealCase.PlayerCount {
		game.Players = append(game.Players, &Player{ID: fmt.Sprintf("p%d", i)})
	}
	return game
}

// membershipByTeam reports, per Team in roster order, the indices of the Players sitting on it.
func membershipByTeam(game *Game) [][]int {
	byTeam := make(map[string][]int, len(game.Teams))
	for i, player := range game.Players {
		byTeam[player.TeamID] = append(byTeam[player.TeamID], i)
	}
	membership := make([][]int, len(game.Teams))
	for i, team := range game.Teams {
		membership[i] = byTeam[team.ID]
		if membership[i] == nil {
			membership[i] = []int{}
		}
	}
	return membership
}

func identityOrderShuffle(int, func(int, int)) {}

// TestDealAssignmentsMatchesFixture asserts the Online deal reproduces the shared golden split
// for every case, under the identity shuffle seam. The Local engine is checked against the same
// file in web/src/local/engine/teamDeal.test.ts, which is the cross-engine proof that both deal
// round-robin rather than in contiguous chunks.
func TestDealAssignmentsMatchesFixture(t *testing.T) {
	t.Parallel()
	fixture := loadTeamDealFixture(t)
	for _, dealCase := range fixture.Cases {
		t.Run(dealCase.Name, func(t *testing.T) {
			t.Parallel()
			game := gameFromTeamDealCase(dealCase)
			game.dealAssignments(identityOrderShuffle)
			got := membershipByTeam(game)
			if fmt.Sprint(got) != fmt.Sprint(dealCase.Teams) {
				t.Fatalf("membership = %v, want %v", got, dealCase.Teams)
			}
		})
	}
}

// TestDealAssignmentsReportsOnlyRealMoves pins the fan-out contract: the deal reports each moved
// Player with the Team they landed on, and a re-deal that reproduces the same seating reports
// nothing, so no redundant playerTeamChanged reaches clients.
func TestDealAssignmentsReportsOnlyRealMoves(t *testing.T) {
	t.Parallel()
	game := gameFromTeamDealCase(teamDealCase{PlayerCount: 4, TeamCount: 2})

	changed := game.dealAssignments(identityOrderShuffle)
	if len(changed) != 4 {
		t.Fatalf("first deal moved %d players, want 4", len(changed))
	}
	for _, moved := range changed {
		if got := game.PlayerByID(moved.PlayerID); got == nil || got.TeamID != moved.TeamID {
			t.Fatalf("reported %+v, but roster has %v", moved, got)
		}
	}

	if again := game.dealAssignments(identityOrderShuffle); len(again) != 0 {
		t.Fatalf("identical re-deal reported %v, want no moves", again)
	}
}

// TestDealAssignmentsToleratesNoTeams covers the defensive branch: RemoveTeam keeps the roster at
// minTeams so a Teams Game never actually reaches zero Teams, but the deal must not divide by
// zero if it ever did.
func TestDealAssignmentsToleratesNoTeams(t *testing.T) {
	t.Parallel()
	game := gameFromTeamDealCase(teamDealCase{PlayerCount: 3, TeamCount: 0})
	if changed := game.dealAssignments(identityOrderShuffle); len(changed) != 0 {
		t.Fatalf("deal with no teams reported %v, want no moves", changed)
	}
}

// TestClearAssignmentsReportsOnlyRealMoves is the Bench-reset twin: assigned Players are reported
// with an empty TeamID, and clearing an already-empty roster is silent.
func TestClearAssignmentsReportsOnlyRealMoves(t *testing.T) {
	t.Parallel()
	game := gameFromTeamDealCase(teamDealCase{PlayerCount: 4, TeamCount: 2})
	game.dealAssignments(identityOrderShuffle)

	changed := game.clearAssignments()
	if len(changed) != 4 {
		t.Fatalf("cleared %d players, want 4", len(changed))
	}
	for _, moved := range changed {
		if moved.TeamID != "" {
			t.Fatalf("cleared %+v, want an empty TeamID (the Bench)", moved)
		}
	}
	for _, player := range game.Players {
		if player.TeamID != "" {
			t.Fatalf("player %s still on team %q", player.ID, player.TeamID)
		}
	}

	if again := game.clearAssignments(); len(again) != 0 {
		t.Fatalf("clearing an unassigned roster reported %v, want no moves", again)
	}
}
