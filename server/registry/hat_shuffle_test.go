package registry

import (
	"strings"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

func TestStartPlayShufflesHat(t *testing.T) {
	t.Parallel()
	reg := withShuffle(reverseShuffle)
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)

	for _, text := range []string{"first", "second", "third"} {
		if _, err := reg.SubmitEntry(game.ID, players[0].Player.ID, text); err != nil {
			t.Fatalf("SubmitEntry %q: %v", text, err)
		}
	}
	if _, err := reg.StartPlay(game.ID, asHost(t, reg, game.ID)); err != nil {
		t.Fatalf("StartPlay: %v", err)
	}

	stored := reg.Get(game.ID)
	if got := hatTexts(stored.Hat); got != "third,second,first" {
		t.Fatalf("Round 1 hat order = %q, want shuffled third,second,first", got)
	}
	if got := hatTexts(stored.SealedEntries); got != "first,second,third" {
		t.Fatalf("sealed order = %q, want submission order preserved", got)
	}
}

func TestRoundStartReshufflesHat(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 26, 12, 0, 0, 0, time.UTC)
	reg := withShuffle(reverseShuffle, swapFirstTwoShuffle)
	reg.now = func() time.Time { return now }

	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)
	for _, text := range []string{"alpha", "beta", "gamma"} {
		if _, err := reg.SubmitEntry(game.ID, players[0].Player.ID, text); err != nil {
			t.Fatalf("SubmitEntry %q: %v", text, err)
		}
	}
	if _, err := reg.StartPlay(game.ID, asHost(t, reg, game.ID)); err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	if got := hatTexts(reg.Get(game.ID).Hat); got != "gamma,beta,alpha" {
		t.Fatalf("Round 1 hat order = %q, want shuffled gamma,beta,alpha", got)
	}

	// Emptying the Hat mid-Turn carries over to the same unit and refills the Hat for the next
	// Round on confirm (issue 75, ADR 0016) — the refill reshuffles the sealed pool with the next
	// injected shuffle, so no intermission auto-advance is needed to see the reshuffled order.
	if res := playRoundToBoundary(t, reg, game.ID); res.Boundary != domain.GotItRoundCarry {
		t.Fatalf("Round 1 boundary = %q, want roundCarry", res.Boundary)
	}
	if got := hatTexts(reg.Get(game.ID).Hat); got != "beta,alpha,gamma" {
		t.Fatalf("Round 2 hat order = %q, want reshuffled beta,alpha,gamma", got)
	}
}

func hatTexts(entries []domain.HatEntry) string {
	texts := make([]string, len(entries))
	for i, entry := range entries {
		texts[i] = entry.Text
	}
	return strings.Join(texts, ",")
}
