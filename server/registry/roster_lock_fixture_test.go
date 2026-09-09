package registry

import (
	"encoding/json"
	"fmt"
	"os"
	"testing"
)

// rosterLockFixturePath is the shared fixture, relative to the server package directory. The
// client mirror (web/src/game/lobbyStartBlockReason.test.ts) reads the same file, so a roster
// added on one side is checked on both.
const rosterLockFixturePath = "../../testdata/lobby_roster_cases.json"

type rosterLockCase struct {
	Name string `json:"name"`
	// PlayFormat is the wire string ("teams" or "freeForAll").
	PlayFormat string `json:"playFormat"`
	// Teams lists Team IDs (the fixture uses the label as the ID).
	Teams []string `json:"teams"`
	// Players lists each Player's Team ID, or "" for an unassigned Player.
	Players []string `json:"players"`
	CanLock bool     `json:"canLock"`
}

type rosterLockFixture struct {
	Cases []rosterLockCase `json:"cases"`
}

func loadRosterLockFixture(t *testing.T) rosterLockFixture {
	t.Helper()
	raw, err := os.ReadFile(rosterLockFixturePath)
	if err != nil {
		t.Fatalf("read fixture: %v", err)
	}
	var fixture rosterLockFixture
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatalf("parse fixture: %v", err)
	}
	if len(fixture.Cases) == 0 {
		t.Fatal("fixture has no cases")
	}
	return fixture
}

func gameFromRosterCase(t *testing.T, rosterCase rosterLockCase) *Game {
	t.Helper()
	format, err := parsePlayFormat(rosterCase.PlayFormat)
	if err != nil {
		t.Fatalf("case %q: bad playFormat: %v", rosterCase.Name, err)
	}
	game := &Game{Stage: StageConfiguration, PlayFormat: format}
	for _, id := range rosterCase.Teams {
		game.Teams = append(game.Teams, Team{ID: id, Name: id})
	}
	for i, teamID := range rosterCase.Players {
		game.Players = append(game.Players, &Player{ID: fmt.Sprintf("p%d", i), TeamID: teamID})
	}
	return game
}

// TestRosterLockMatchesFixture asserts the authoritative canLockRoster accepts exactly the
// rosters the shared fixture marks ready. The client's lobbyStartBlockReason is checked against
// the same fixture in web/src/game/lobbyStartBlockReason.test.ts, so the UX affordance cannot
// diverge from this server rule.
func TestRosterLockMatchesFixture(t *testing.T) {
	t.Parallel()
	fixture := loadRosterLockFixture(t)
	for _, c := range fixture.Cases {
		t.Run(c.Name, func(t *testing.T) {
			t.Parallel()
			game := gameFromRosterCase(t, c)
			if got := game.canLockRoster(); got != c.CanLock {
				t.Fatalf("canLockRoster() = %v, want %v", got, c.CanLock)
			}
		})
	}
}
