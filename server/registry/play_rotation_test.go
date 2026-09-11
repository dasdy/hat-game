package registry

import (
	"slices"
	"sort"
	"testing"

	"github.com/dasdy/hat-game/server/domain"
)

// Issue 71 / ADR 0015: the Turn-rotation order is shuffled once at StartPlay and frozen for the
// whole Game. These tests pin a reverse shuffle so the permutation is known and assertable.

// assertSameSet fails unless got and want hold the same IDs regardless of order.
func assertSameSet(t *testing.T, label string, got, want []string) {
	t.Helper()
	gotSorted := append([]string(nil), got...)
	wantSorted := append([]string(nil), want...)
	sort.Strings(gotSorted)
	sort.Strings(wantSorted)
	if len(gotSorted) != len(wantSorted) {
		t.Fatalf("%s: %v is not a permutation of %v (length)", label, got, want)
	}
	for i := range gotSorted {
		if gotSorted[i] != wantSorted[i] {
			t.Fatalf("%s: %v is not a permutation of %v", label, got, want)
		}
	}
}

func TestStartPlayShufflesTeamOrderAndDescriberOrder(t *testing.T) {
	t.Parallel()
	// reachPlay assigns Mara,Theo -> teamA and Iris,Jonas -> teamB (roster order). A reverse
	// shuffle flips the unit order to [teamB, teamA] and each Team's Describer order.
	reg := withOrderShuffle(reverseShuffle)
	gameID, players, teamA, teamB := reachPlay(t, reg, "a", "b")
	mara, theo, iris, jonas := players[0].Player.ID, players[1].Player.ID, players[2].Player.ID, players[3].Player.ID

	stored := reg.Get(gameID)
	if got, want := stored.TeamOrder, []string{teamB, teamA}; !slices.Equal(got, want) {
		t.Fatalf("TeamOrder = %v, want reversed %v", got, want)
	}
	assertSameSet(t, "TeamOrder", stored.TeamOrder, []string{teamA, teamB})

	if got, want := stored.MemberOrder[teamA], []string{theo, mara}; !slices.Equal(got, want) {
		t.Fatalf("teamA Describer order = %v, want reversed %v", got, want)
	}
	if got, want := stored.MemberOrder[teamB], []string{jonas, iris}; !slices.Equal(got, want) {
		t.Fatalf("teamB Describer order = %v, want reversed %v", got, want)
	}
	assertSameSet(t, "teamA members", stored.MemberOrder[teamA], []string{mara, theo})
	assertSameSet(t, "teamB members", stored.MemberOrder[teamB], []string{iris, jonas})

	// Opening Turn: first unit in TeamOrder is teamB, first Describer is that Team's first member.
	if stored.ActiveTeamID() != teamB {
		t.Fatalf("opening unit = %q, want teamB %q", stored.ActiveTeamID(), teamB)
	}
	if stored.DescriberID != jonas {
		t.Fatalf("opening Describer = %q, want Jonas %q", stored.DescriberID, jonas)
	}
}

func TestRotationOrderStableAcrossAllRounds(t *testing.T) {
	t.Parallel()
	reg := withOrderShuffle(reverseShuffle)
	gameID, players, teamA, teamB := reachPlay(t, reg, "a", "b")
	theo, iris, jonas := players[1].Player.ID, players[2].Player.ID, players[3].Player.ID

	stored := reg.Get(gameID)
	wantTeamOrder := append([]string(nil), stored.TeamOrder...)
	wantMemberA := append([]string(nil), stored.MemberOrder[teamA]...)
	wantMemberB := append([]string(nil), stored.MemberOrder[teamB]...)

	// Each Round is ended via the timeout path (reachRoundIntermission), so the Round ends with no
	// leftover time and the rotation advances to the next unit rather than carrying over (issue 75,
	// ADR 0016). Across the three Rounds the pointers carry forward through the frozen order:
	// teamB(Jonas) -> teamA(Theo) -> teamB(Iris), demonstrating both stable unit order and the
	// reversed within-Team Describer rotation.
	wantDescribers := []string{jonas, theo, iris}
	for round := 1; round <= 3; round++ {
		stored = reg.Get(gameID)
		if !slices.Equal(stored.TeamOrder, wantTeamOrder) {
			t.Fatalf("Round %d TeamOrder = %v, want frozen %v", round, stored.TeamOrder, wantTeamOrder)
		}
		if !slices.Equal(stored.MemberOrder[teamA], wantMemberA) || !slices.Equal(stored.MemberOrder[teamB], wantMemberB) {
			t.Fatalf("Round %d MemberOrder changed: %v", round, stored.MemberOrder)
		}
		if stored.DescriberID != wantDescribers[round-1] {
			t.Fatalf("Round %d Describer = %q, want %q", round, stored.DescriberID, wantDescribers[round-1])
		}

		res := reachRoundIntermission(t, reg, gameID, "")
		if round < 3 {
			if res.Boundary != domain.GotItRoundEnded {
				t.Fatalf("Round %d boundary = %q, want roundEnded", round, res.Boundary)
			}
			if _, err := reg.StartNextRound(gameID); err != nil {
				t.Fatalf("Round %d StartNextRound: %v", round, err)
			}
		} else if res.Boundary != domain.GotItFinished {
			t.Fatalf("Round 3 boundary = %q, want finished", res.Boundary)
		}
	}
}

func TestFFAStartPlayShufflesPlayerOrder(t *testing.T) {
	t.Parallel()
	reg := withOrderShuffle(reverseShuffle)
	gameID, players := reachFFAPlay(t, reg, []string{"Mara", "Theo", "Iris"}, "a", "b")
	mara, theo, iris := players[0].Player.ID, players[1].Player.ID, players[2].Player.ID

	stored := reg.Get(gameID)
	if got, want := stored.TeamOrder, []string{iris, theo, mara}; !slices.Equal(got, want) {
		t.Fatalf("FFA rotation = %v, want reversed %v", got, want)
	}
	assertSameSet(t, "FFA rotation", stored.TeamOrder, []string{mara, theo, iris})
	// FFA has no within-unit Describer order: the active Player is the Describer.
	if len(stored.MemberOrder) != 0 {
		t.Fatalf("FFA MemberOrder = %v, want empty", stored.MemberOrder)
	}
	if stored.DescriberID != iris {
		t.Fatalf("opening Describer = %q, want Iris %q", stored.DescriberID, iris)
	}
}
