package main

import (
	"testing"
	"time"
)

func TestPhaseTransitions_startToRecapToAwaitingStart(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	describer := players[0].Player.ID

	stored := reg.Get(gameID)
	if stored.Phase != PhaseAwaitingStart {
		t.Fatalf("after StartPlay phase = %v, want awaitingStart", stored.Phase)
	}

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if reg.Get(gameID).Phase != PhaseInProgress {
		t.Fatalf("after StartTurn phase = %v, want inProgress", reg.Get(gameID).Phase)
	}

	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt first: %v", err)
	}
	if reg.Get(gameID).Phase != PhaseInProgress {
		t.Fatalf("after first GotIt phase = %v, want inProgress (second Entry in hand)", reg.Get(gameID).Phase)
	}
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt last: %v", err)
	}
	if reg.Get(gameID).Phase != PhaseRecap {
		t.Fatalf("after last GotIt phase = %v, want recap", reg.Get(gameID).Phase)
	}

	if _, err := reg.ConfirmTurnRecap(gameID, describer); err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if reg.Get(gameID).Phase != PhaseAwaitingStart {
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
	beforeTeam := reg.Get(gameID).activeTeamID()

	transitions := reg.ExpireTurns(now.Add(defaultTurnDuration + time.Second))
	if len(transitions) != 1 {
		t.Fatalf("ExpireTurns = %d, want 1", len(transitions))
	}
	stored := reg.Get(gameID)
	if stored.Phase != PhaseRecap {
		t.Fatalf("after timeout phase = %v, want recap", stored.Phase)
	}
	if stored.activeTeamID() != beforeTeam || stored.activeTeamID() != teamA {
		t.Fatalf("rotation advanced before confirm: team = %q, want %q", stored.activeTeamID(), teamA)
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
	if res.Boundary != gotItEnterRecap {
		t.Fatalf("boundary = %v, want recap entry", res.Boundary)
	}
	stored := reg.Get(gameID)
	if stored.Phase != PhaseRecap {
		t.Fatalf("phase = %v, want recap", stored.Phase)
	}
	if stored.RecapPendingBoundary != gotItRoundEnded {
		t.Fatalf("pending = %v, want roundEnded", stored.RecapPendingBoundary)
	}
}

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
	beforeTeam := reg.Get(gameID).activeTeamID()
	if beforeTeam != teamA {
		t.Fatalf("active team before confirm = %q, want %q", beforeTeam, teamA)
	}

	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Boundary != gotItRoundEnded {
		t.Fatalf("boundary = %v, want roundEnded", confirmed.Boundary)
	}
	stored := reg.Get(gameID)
	if stored.inTurnProgress() {
		t.Fatal("Turn still in progress during intermission")
	}
	if stored.activeTeamID() != teamA {
		t.Fatalf("rotation advanced during round-end recap: team = %q, want %q", stored.activeTeamID(), teamA)
	}
	if stored.IntermissionUntil.IsZero() {
		t.Fatal("expected intermission deadline after round-end confirm")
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
