package main

// Registry-level fixtures for the transport tests: enough of a Game to dial into.
//
// The registry package keeps its own copy of the equivalents (registry/fixtures_test.go). They
// cannot be shared: registry's tests are white-box (package registry), so importing a package
// that imports registry would be an import cycle. These are written against the exported API
// instead, and only cover what a transport test needs to reach a given Stage.

import (
	"net/http"
	"sync"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
)

const renamedTeamName = "Blues"

// testHandler builds the HTTP handler with permissive security settings for tests.
func testHandler(reg *registry.Registry, hub *Hub) http.Handler {
	sec := NewSecurity(SecurityConfig{})
	return newServer(reg, hub, sec)
}

// withClock pins the registry clock so tests place games at a precise point in time.
func withClock(now time.Time) *registry.Registry {
	return registry.NewRegistry(registry.WithClock(func() time.Time { return now }))
}

// withOrderShuffle pins the Turn-rotation shuffle (issue 71) so tests assert a known permutation.
func withOrderShuffle(fn func(n int, swap func(i, j int))) *registry.Registry {
	return registry.NewRegistry(registry.WithOrderShuffle(fn))
}

// mustCreate calls Registry.Create and fails the test on error.
func mustCreate(t *testing.T, reg *registry.Registry) *domain.Game {
	t.Helper()
	game, err := reg.Create()
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	return game
}

func joinPlayers(t *testing.T, reg *registry.Registry, gameID string, names ...string) []registry.JoinResult {
	t.Helper()
	results := make([]registry.JoinResult, 0, len(names))
	for _, name := range names {
		result, err := reg.Join(gameID, name, "", "")
		if err != nil {
			t.Fatalf("join %q: %v", name, err)
		}
		results = append(results, result)
	}
	return results
}

func assignAllToTeams(
	t *testing.T, reg *registry.Registry, gameID string, teamA, teamB string, players []registry.JoinResult,
) {
	t.Helper()
	for i, player := range players {
		teamID := teamA
		if i >= domain.MinPlayersPerTeam {
			teamID = teamB
		}
		if err := reg.PickTeam(gameID, player.Player.ID, teamID); err != nil {
			t.Fatalf("pick team for %q: %v", player.Player.Nickname, err)
		}
	}
}

func lockRosterOK(t *testing.T, reg *registry.Registry, gameID string) {
	t.Helper()
	if _, _, err := reg.LockRoster(gameID); err != nil {
		t.Fatalf("LockRoster: %v", err)
	}
}

// submitEntryOK submits one Entry and fails the test on error, returning the result so callers
// can address the Entry by its id.
func submitEntryOK(t *testing.T, reg *registry.Registry, gameID, playerID, text string) registry.SubmitEntryResult {
	t.Helper()
	result, err := reg.SubmitEntry(gameID, playerID, text)
	if err != nil {
		t.Fatalf("SubmitEntry %q: %v", text, err)
	}
	return result
}

// lockedSubmission builds a four-player, two-team Game locked into the Submission stage.
func lockedSubmission(t *testing.T, reg *registry.Registry) (string, []registry.JoinResult) {
	t.Helper()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)
	return game.ID, players
}

// The two Team ids are returned for the tests that assert rotation across Teams; the rest
// discard them.
//
//nolint:unparam // signature mirrors the registry-side fixture so the two read side by side
func reachPlay(
	t *testing.T, reg *registry.Registry, entries ...string,
) (string, []registry.JoinResult, string, string) {
	t.Helper()
	game := mustCreate(t, reg)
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

// reachRoundIntermission drives the active unit's Turn to a scoreboard intermission via the
// timeout path (ADR 0016): every Entry but the last is guessed, the Turn times out with the
// final Entry in hand, and recap credits it — so the Round ends with no leftover time. now must
// be the registry's current time, which the caller pinned with withClock.
func reachRoundIntermission(
	t *testing.T, reg *registry.Registry, gameID, guesserID string, now time.Time,
) registry.ConfirmRecapResult {
	t.Helper()
	describer := reg.Get(gameID).DescriberID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	for len(reg.Get(gameID).Hat) > 0 {
		res, err := reg.GotIt(gameID, describer, guesserID)
		if err != nil {
			t.Fatalf("GotIt: %v", err)
		}
		if res.Boundary != domain.GotItContinue {
			t.Fatalf("GotIt boundary = %v while draining, want continue", res.Boundary)
		}
	}
	inHand := reg.Get(gameID).CurrentEntry
	if inHand == nil {
		t.Fatalf("reachRoundIntermission: no in-hand Entry to time out")
	}
	entryID := inHand.ID
	reg.Get(gameID).Deadline = now.Add(-time.Second)
	if got := reg.ExpireTurns(now); len(got) != 1 {
		t.Fatalf("ExpireTurns = %d, want 1", len(got))
	}
	rev := domain.TurnRevision{EntryID: entryID, Outcome: domain.TurnOutcomeGot, GuesserID: guesserID}
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{rev}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	result, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	return result
}

// movingClock is a test clock the caller advances. Before the registry became its own package
// these tests assigned Registry.now directly; the clock is injected through WithClock now, so
// advancing it means moving the value the injected function reads.
type movingClock struct {
	mu  sync.Mutex
	now time.Time
}

func (c *movingClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func (c *movingClock) Set(now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = now
}

// withMovingClock returns a Registry reading a clock the test can advance, plus the clock.
func withMovingClock(now time.Time) (*registry.Registry, *movingClock) {
	clock := &movingClock{now: now}
	return registry.NewRegistry(registry.WithClock(clock.Now)), clock
}

func identityOrderShuffle(int, func(int, int)) {}
