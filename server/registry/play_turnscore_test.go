package registry

import (
	"testing"

	"github.com/dasdy/hat-game/server/domain"
)

// TestTeamsTurnScoreRunningTotal asserts the running net Turn Score that rides the live
// entryGuessed/entryPenalized events (the live turn HUD): +1 per Got it, −1 per Penalty.
func TestTeamsTurnScoreRunningTotal(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "one", "two", "three")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	got, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if got.Boundary != domain.GotItContinue {
		t.Fatalf("Boundary = %v, want GotItContinue", got.Boundary)
	}
	if got.TurnScore != 1 {
		t.Fatalf("TurnScore after Got it = %d, want 1", got.TurnScore)
	}

	pen, err := reg.Penalty(gameID, describer)
	if err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	if pen.Boundary != domain.GotItContinue {
		t.Fatalf("Boundary = %v, want GotItContinue", pen.Boundary)
	}
	if pen.TurnScore != 0 {
		t.Fatalf("TurnScore after Penalty = %d, want 0", pen.TurnScore)
	}
}

// TestFFATurnScoreAggregatesCredit asserts the FFA aggregate running Turn Score: a Got it
// credited to a Guesser (other than the Describer) is +2 (Describer) + 1 (Guesser) = 3.
func TestFFATurnScoreAggregatesCredit(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players := reachFFAPlay(t, reg, []string{"Mara", "Theo"}, "a", "b", "c")
	describer := players[0].Player.ID
	guesser := players[1].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	res, err := reg.GotIt(gameID, describer, guesser)
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if res.Boundary != domain.GotItContinue {
		t.Fatalf("Boundary = %v, want GotItContinue", res.Boundary)
	}
	if res.TurnScore != 3 {
		t.Fatalf("FFA TurnScore = %d, want 3", res.TurnScore)
	}
}
