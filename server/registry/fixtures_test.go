package registry

import (
	"errors"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

func assertCommandError(t *testing.T, err error, wantCode string) {
	t.Helper()
	var cmdErr domain.CommandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != wantCode {
		t.Fatalf("error = %v, want code %s", err, wantCode)
	}
}

// asHost returns the current Host ID for Host-gated registry calls in tests.
func asHost(t *testing.T, reg *Registry, gameID string) string {
	t.Helper()
	hostID, ok := reg.HostID(gameID)
	if !ok {
		t.Fatalf("asHost: game %s not found", gameID)
	}
	if hostID == "" {
		t.Fatalf("asHost: game %s has no Host yet; Join before Host-gated calls", gameID)
	}
	return hostID
}

const renamedTeamName = "Blues"
const notDescriberCode = "NOT_DESCRIBER"

// place games at a precise point in time.
func withClock(now time.Time) *Registry {
	return NewRegistry(WithClock(func() time.Time { return now }))
}

// mustCreate calls Registry.Create and fails the test on error.
func mustCreate(t *testing.T, reg *Registry, params ...domain.GameParams) *domain.Game {
	t.Helper()
	game, err := reg.Create(params...)
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	return game
}

// withShuffle pins Hat draw order for tests. Each shuffle call runs the next function in order;
// the last function repeats for any further shuffles.
func withShuffle(shuffles ...func(n int, swap func(i, j int))) *Registry {
	if len(shuffles) == 0 {
		return NewRegistry()
	}
	call := 0
	return NewRegistry(WithShuffle(func(n int, swap func(i, j int)) {
		fn := shuffles[call]
		if call < len(shuffles)-1 {
			call++
		}
		fn(n, swap)
	}))
}

// withOrderShuffle pins the Turn-rotation shuffle (issue 71) so tests can assert a known
// permutation. The Hat shuffle keeps its own seam (rand.Shuffle by default); only the rotation
// order is affected here.
func withOrderShuffle(fn func(n int, swap func(i, j int))) *Registry {
	return NewRegistry(WithOrderShuffle(fn))
}

func reverseShuffle(n int, swap func(i, j int)) {
	for i, j := 0, n-1; i < j; i, j = i+1, j-1 {
		swap(i, j)
	}
}

func swapFirstTwoShuffle(n int, swap func(i, j int)) {
	if n <= 1 {
		return
	}
	swap(0, 1)
}
func joinPlayers(t *testing.T, reg *Registry, gameID string, names ...string) []JoinResult {
	t.Helper()
	results := make([]JoinResult, 0, len(names))
	for _, name := range names {
		result, err := reg.Join(gameID, name, "", "")
		if err != nil {
			t.Fatalf("join %q: %v", name, err)
		}
		results = append(results, result)
	}
	return results
}
func assignAllToTeams(t *testing.T, reg *Registry, gameID string, teamA, teamB string, players []JoinResult) {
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
func lockRosterOK(t *testing.T, reg *Registry, gameID string) {
	t.Helper()
	if _, _, _, err := reg.LockRoster(gameID, asHost(t, reg, gameID)); err != nil {
		t.Fatalf("LockRoster: %v", err)
	}
}

// Players, and the two Team IDs in TeamOrder order.
// submitEntryOK submits one Entry and fails the test on error, returning the result so callers
// can address the Entry by its id.
func submitEntryOK(t *testing.T, reg *Registry, gameID, playerID, text string) SubmitEntryResult {
	t.Helper()
	result, err := reg.SubmitEntry(gameID, playerID, text)
	if err != nil {
		t.Fatalf("SubmitEntry %q: %v", text, err)
	}
	return result
}

// lockedSubmission builds a four-player, two-team Game locked into the Submission stage.
func lockedSubmission(t *testing.T, reg *Registry) (string, []JoinResult) {
	t.Helper()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)
	return game.ID, players
}

func reachPlay(t *testing.T, reg *Registry, entries ...string) (string, []JoinResult, string, string) {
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
	if _, err := reg.StartPlay(game.ID, asHost(t, reg, game.ID)); err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	return game.ID, players, teamA, teamB
}

// useHardPenalty opts a Game into Hard penalty mode (ADR 0009 / 0018: −1, Penalty hold until
// Turn close). Easy (frictionless discard, issue 69 / ADR 0014) is the default, so tests that
// exercise the hold/deduction mechanics call this after reaching Play.
func useHardPenalty(t *testing.T, reg *Registry, gameID string) {
	t.Helper()
	game := reg.Get(gameID)
	if game == nil {
		t.Fatalf("useHardPenalty: game %s not found", gameID)
	}
	game.PenaltyMode = domain.PenaltyModeHard
}

// playRoundToBoundary drains the Hat through Got it calls, confirms recap, and returns the
// round-boundary result (after recap confirm when the Hat empties).
func playRoundToBoundary(t *testing.T, reg *Registry, gameID string) GotItResult {
	t.Helper()
	describer := reg.Get(gameID).DescriberID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	for {
		res, err := reg.GotIt(gameID, describer, "")
		if err != nil {
			t.Fatalf("GotIt: %v", err)
		}
		if res.Boundary == domain.GotItEnterRecap {
			confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
			if err != nil {
				t.Fatalf("ConfirmTurnRecap: %v", err)
			}
			return GotItResult{
				Boundary:             confirmed.Boundary,
				Scores:               confirmed.Scores,
				Round:                confirmed.Round,
				RoundScores:          confirmed.RoundScores,
				IntermissionDeadline: confirmed.IntermissionDeadline,
				Scoreboard:           confirmed.Scoreboard,
			}
		}
		if res.Boundary != domain.GotItContinue {
			return res
		}
	}
}

// reachRoundIntermission drives the active unit's Turn to a scoreboard intermission via the timeout
// path. Since issue 75 (ADR 0016) a Round ends into an intermission — next unit, full clock — only
// when it ends with no leftover time (the clock ran out); a mid-Turn Hat exhaustion carries the
// leftover time over to the same unit instead (playRoundToBoundary exercises that). Here the Turn
// Got-its every Entry but the last, times out with the final Entry in hand, credits it in recap, and
// confirms — so the Hat empties under the timeout reason and takes the intermission path. guesserID
// is the credited Guesser in Free-for-all (empty in Teams). Returns the confirmed result.
func reachRoundIntermission(t *testing.T, reg *Registry, gameID, guesserID string) ConfirmRecapResult {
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
	reg.Get(gameID).Deadline = reg.now().Add(-time.Second)
	if got := reg.ExpireTurns(reg.now()); len(got) != 1 {
		t.Fatalf("ExpireTurns = %d, want 1", len(got))
	}
	rev := domain.TurnRevision{EntryID: entryID, Outcome: domain.TurnOutcomeGot, GuesserID: guesserID}
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{rev}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	return confirmRecapOK(t, reg, gameID, describer)
}

func confirmRecapOK(t *testing.T, reg *Registry, gameID, describerID string) ConfirmRecapResult {
	t.Helper()
	result, err := reg.ConfirmTurnRecap(gameID, describerID)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	return result
}

func expireAndConfirmTurn(t *testing.T, reg *Registry, gameID string, expireAt time.Time) {
	t.Helper()
	stored := reg.Get(gameID)
	if stored.InRecap() {
		confirmRecapOK(t, reg, gameID, stored.DescriberID)
		return
	}
	if stored.Phase != domain.PhaseInProgress {
		return
	}
	transitions := reg.ExpireTurns(expireAt)
	if len(transitions) != 1 {
		t.Fatalf("ExpireTurns = %v, want 1", transitions)
	}
	stored = reg.Get(gameID)
	if stored.InRecap() {
		confirmRecapOK(t, reg, gameID, stored.DescriberID)
	}
}
