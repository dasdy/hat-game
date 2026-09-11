// Package testutil holds the Registry-level fixtures the transport tests share: enough of a
// Game, driven through the registry's exported API, to reach a given Stage.
//
// It sits below both packages that use it. `main` and `server/hub` can import it because it
// imports neither of them; `server/registry`'s own tests cannot, because they are white-box
// (package registry) and importing a package that imports registry would be a cycle. Those keep
// their own copy in registry/fixtures_test.go. ADR 0013 suggested this home for shared fixtures
// and phase 1 could not use it — the transport was still package main, so there was only one
// consumer. Phase 3 gives it two.
//
// Only _test.go files import this package, so `testing` never links into the shipped binary.
package testutil

import (
	"sync"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
)

// RenamedTeamName is the name the rename-team fixtures assert on.
const RenamedTeamName = "Blues"

// WithClock pins the registry clock so tests place games at a precise point in time.
func WithClock(now time.Time) *registry.Registry {
	return registry.NewRegistry(registry.WithClock(func() time.Time { return now }))
}

// WithOrderShuffle pins the Turn-rotation shuffle (issue 71) so tests assert a known permutation.
func WithOrderShuffle(fn func(n int, swap func(i, j int))) *registry.Registry {
	return registry.NewRegistry(registry.WithOrderShuffle(fn))
}

// IdentityOrderShuffle is the no-op permutation: rotation order stays roster order.
func IdentityOrderShuffle(int, func(int, int)) {}

// AsHost returns the current Host ID for Host-gated registry calls in tests.
func AsHost(t *testing.T, reg *registry.Registry, gameID string) string {
	t.Helper()
	hostID, ok := reg.HostID(gameID)
	if !ok {
		t.Fatalf("AsHost: game %s not found", gameID)
	}
	if hostID == "" {
		t.Fatalf("AsHost: game %s has no Host yet; Join before Host-gated calls", gameID)
	}
	return hostID
}

// MustCreate calls Registry.Create and fails the test on error.
func MustCreate(t *testing.T, reg *registry.Registry) *domain.Game {
	t.Helper()
	game, err := reg.Create()
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	return game
}

// JoinPlayers seats one Player per name and fails the test on the first rejection.
func JoinPlayers(t *testing.T, reg *registry.Registry, gameID string, names ...string) []registry.JoinResult {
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

// AssignAllToTeams splits players evenly across two Teams, filling teamA to the minimum first.
func AssignAllToTeams(
	t *testing.T, reg *registry.Registry, gameID string, teamA, teamB string, players []registry.JoinResult,
) {
	t.Helper()
	for i, player := range players {
		teamID := teamA
		if i >= domain.MinPlayersPerTeam {
			teamID = teamB
		}
		if _, err := reg.PickTeam(gameID, player.Player.ID, teamID); err != nil {
			t.Fatalf("pick team for %q: %v", player.Player.Nickname, err)
		}
	}
}

// LockRosterOK locks the roster and fails the test on error.
func LockRosterOK(t *testing.T, reg *registry.Registry, gameID string) {
	t.Helper()
	if _, _, _, err := reg.LockRoster(gameID, AsHost(t, reg, gameID)); err != nil {
		t.Fatalf("LockRoster: %v", err)
	}
}

// SubmitEntryOK submits one Entry and fails the test on error, returning the result so callers
// can address the Entry by its id.
func SubmitEntryOK(t *testing.T, reg *registry.Registry, gameID, playerID, text string) registry.SubmitEntryResult {
	t.Helper()
	result, err := reg.SubmitEntry(gameID, playerID, text)
	if err != nil {
		t.Fatalf("SubmitEntry %q: %v", text, err)
	}
	return result
}

// LockedSubmission builds a four-player, two-team Game locked into the Submission stage.
func LockedSubmission(t *testing.T, reg *registry.Registry) (string, []registry.JoinResult) {
	t.Helper()
	game := MustCreate(t, reg)
	players := JoinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	AssignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	LockRosterOK(t, reg, game.ID)
	return game.ID, players
}

// ReachPlay builds a four-player, two-team Game seeded with entries and started into Play. The
// two Team ids are returned for the tests that assert rotation across Teams; the rest discard
// them.
func ReachPlay(
	t *testing.T, reg *registry.Registry, entries ...string,
) (string, []registry.JoinResult, string, string) {
	t.Helper()
	game := MustCreate(t, reg)
	players := JoinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	teamA, teamB := game.Teams[0].ID, game.Teams[1].ID
	AssignAllToTeams(t, reg, game.ID, teamA, teamB, players)
	LockRosterOK(t, reg, game.ID)
	for _, text := range entries {
		if _, err := reg.SubmitEntry(game.ID, players[0].Player.ID, text); err != nil {
			t.Fatalf("SubmitEntry %q: %v", text, err)
		}
	}
	if _, err := reg.StartPlay(game.ID, AsHost(t, reg, game.ID)); err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	return game.ID, players, teamA, teamB
}

// ReachRoundIntermission drives the active unit's Turn to a scoreboard intermission via the
// timeout path (ADR 0016): every Entry but the last is guessed, the Turn times out with the
// final Entry in hand, and recap credits it — so the Round ends with no leftover time. now must
// be the registry's current time, which the caller pinned with WithClock.
func ReachRoundIntermission(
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
		t.Fatalf("ReachRoundIntermission: no in-hand Entry to time out")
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

// MovingClock is a test clock the caller advances. Before the registry became its own package
// these tests assigned Registry.now directly; the clock is injected through WithClock now, so
// advancing it means moving the value the injected function reads.
type MovingClock struct {
	mu  sync.Mutex
	now time.Time
}

// Now reports the pinned instant.
func (c *MovingClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

// Set moves the clock to now.
func (c *MovingClock) Set(now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = now
}

// WithMovingClock returns a Registry reading a clock the test can advance, plus the clock.
func WithMovingClock(now time.Time) (*registry.Registry, *MovingClock) {
	clock := &MovingClock{now: now}
	return registry.NewRegistry(registry.WithClock(clock.Now)), clock
}
