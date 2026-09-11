package registry

import (
	"testing"
	"time"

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

func TestExpireTurnsUsesClosePipeline(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	beforeTeam := reg.Get(gameID).ActiveTeamID()

	transitions := reg.ExpireTurns(now.Add(domain.DefaultTurnDuration + time.Second))
	if len(transitions) != 1 {
		t.Fatalf("ExpireTurns = %d, want 1", len(transitions))
	}
	stored := reg.Get(gameID)
	if stored.Phase != domain.PhaseRecap {
		t.Fatalf("after timeout phase = %v, want recap", stored.Phase)
	}
	if stored.ActiveTeamID() != beforeTeam || stored.ActiveTeamID() != teamA {
		t.Fatalf("rotation advanced before confirm: team = %q, want %q", stored.ActiveTeamID(), teamA)
	}
}

func TestHatEmptyUsesClosePipeline(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "only")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	res, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if res.Boundary != domain.GotItEnterRecap {
		t.Fatalf("boundary = %v, want recap entry", res.Boundary)
	}
	stored := reg.Get(gameID)
	if stored.Phase != domain.PhaseRecap {
		t.Fatalf("phase = %v, want recap", stored.Phase)
	}
	if stored.RecapPendingBoundary != domain.GotItRoundEnded {
		t.Fatalf("pending = %v, want roundEnded", stored.RecapPendingBoundary)
	}
}

//nolint:cyclop // one scenario asserts the carry boundary plus the unit/Describer/Round/clock state
func TestRoundBoundaryConfirmUsesClosePipeline(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	beforeTeam := reg.Get(gameID).ActiveTeamID()
	if beforeTeam != teamA {
		t.Fatalf("active team before confirm = %q, want %q", beforeTeam, teamA)
	}

	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	// Emptying the Hat mid-Turn on a non-final Round carries the leftover time over to the same
	// unit (issue 75, ADR 0016): confirm advances the Round without rotating or opening an
	// intermission, and re-arms the same Describer awaiting Start.
	if confirmed.Boundary != domain.GotItRoundCarry {
		t.Fatalf("boundary = %v, want roundCarry", confirmed.Boundary)
	}
	stored := reg.Get(gameID)
	if stored.InTurnProgress() {
		t.Fatal("Turn still in progress after carry-over confirm")
	}
	if stored.ActiveTeamID() != teamA {
		t.Fatalf("carry-over rotated the active unit: team = %q, want %q", stored.ActiveTeamID(), teamA)
	}
	if stored.DescriberID != describer {
		t.Fatalf("carry-over changed the Describer: %q, want %q", stored.DescriberID, describer)
	}
	if stored.Round != 2 {
		t.Fatalf("carry-over Round = %d, want 2", stored.Round)
	}
	if !stored.IntermissionUntil.IsZero() {
		t.Fatal("carry-over must not open a scoreboard intermission")
	}
	if stored.CarryRemaining <= 0 {
		t.Fatalf("carry-over kept no leftover time: %v", stored.CarryRemaining)
	}
}

func TestConfirmTurnCloseMergesPenaltyHold(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.Penalty(gameID, describer); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	stored := reg.Get(gameID)
	if len(stored.PenaltyHold) != 1 {
		t.Fatalf("penalty hold = %d, want 1 before confirm", len(stored.PenaltyHold))
	}
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if len(reg.Get(gameID).PenaltyHold) != 1 {
		t.Fatal("penalty hold should remain until recap confirm")
	}

	if _, err := reg.ConfirmTurnRecap(gameID, describer); err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	stored = reg.Get(gameID)
	if len(stored.PenaltyHold) != 0 {
		t.Fatalf("penalty hold = %d after confirm, want merged into hat", len(stored.PenaltyHold))
	}
	if len(stored.Hat) != 1 {
		t.Fatalf("hat size after confirm = %d, want 1 (held Entry merged)", len(stored.Hat))
	}
}
