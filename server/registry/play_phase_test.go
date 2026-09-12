package registry

import (
	"testing"

	"github.com/dasdy/hat-game/server/domain"
)

func TestPhaseTransitions_startToRecapToAwaitingStart(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	describer := players[0].Player.ID

	stored := reg.Get(gameID)
	if stored.Phase != domain.PhaseAwaitingStart {
		t.Fatalf("after StartPlay phase = %v, want awaitingStart", stored.Phase)
	}

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if reg.Get(gameID).Phase != domain.PhaseInProgress {
		t.Fatalf("after StartTurn phase = %v, want inProgress", reg.Get(gameID).Phase)
	}

	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt first: %v", err)
	}
	if reg.Get(gameID).Phase != domain.PhaseInProgress {
		t.Fatalf("after first GotIt phase = %v, want inProgress (second Entry in hand)", reg.Get(gameID).Phase)
	}
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt last: %v", err)
	}
	if reg.Get(gameID).Phase != domain.PhaseRecap {
		t.Fatalf("after last GotIt phase = %v, want recap", reg.Get(gameID).Phase)
	}

	if _, err := reg.ConfirmTurnRecap(gameID, describer); err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if reg.Get(gameID).Phase != domain.PhaseAwaitingStart {
		t.Fatalf("after confirm phase = %v, want awaitingStart", reg.Get(gameID).Phase)
	}
}
