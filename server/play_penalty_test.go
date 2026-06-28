package main

import (
	"errors"
	"testing"
	"time"
)

func hatHasEntryID(game *Game, id string) bool {
	for _, e := range game.Hat {
		if e.ID == id {
			return true
		}
	}
	return false
}

func holdHasEntryID(game *Game, id string) bool {
	for _, e := range game.PenaltyHold {
		if e.ID == id {
			return true
		}
	}
	return false
}

func TestTeamsPenaltyDebitsScore(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	res, err := reg.Penalty(gameID, players[0].Player.ID)
	if err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	if res.Scores[teamA] != -1 {
		t.Fatalf("score after Penalty = %d, want -1", res.Scores[teamA])
	}
	stored := reg.Get(gameID)
	if got := stored.RoundScores[0][teamA]; got != -1 {
		t.Fatalf("Round 1 subtotal = %d, want -1", got)
	}
}

func TestFFAPenaltyDebitsDescriber(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players := reachFFAPlay(t, reg, []string{"Mara", "Theo"}, "a", "b")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	res, err := reg.Penalty(gameID, describer)
	if err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	if res.Scores[describer] != -1 {
		t.Fatalf("Describer score = %d, want -1", res.Scores[describer])
	}
}

func TestPenaltyHoldsEntryOutsideHatMidTurn(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	stored := reg.Get(gameID)
	penalizedID := stored.CurrentEntry.ID
	if _, err := reg.Penalty(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	stored = reg.Get(gameID)
	if holdHasEntryID(stored, penalizedID) {
		// ok
	} else {
		t.Fatalf("penalized Entry %q not in PenaltyHold", penalizedID)
	}
	if hatHasEntryID(stored, penalizedID) {
		t.Fatalf("penalized Entry %q still in Hat mid-Turn", penalizedID)
	}
}

func TestPenaltyHoldMergesOnTurnEnd(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	stored := reg.Get(gameID)
	penalizedID := stored.CurrentEntry.ID
	if _, err := reg.Penalty(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	transitions := reg.ExpireTurns(now.Add(defaultTurnDuration + time.Second))
	if len(transitions) != 1 {
		t.Fatalf("ExpireTurns = %v, want one transition", transitions)
	}
	stored = reg.Get(gameID)
	if len(stored.PenaltyHold) != 0 {
		t.Fatalf("PenaltyHold = %d after turn end, want 0", len(stored.PenaltyHold))
	}
	if !hatHasEntryID(stored, penalizedID) {
		t.Fatalf("penalized Entry %q not merged into Hat", penalizedID)
	}
}

//nolint:cyclop // one scenario walks penalty, rotation, and draw restriction together
func TestTeamsPenaltyRestrictionBlocksPenalizingTeam(t *testing.T) {
	t.Parallel()
	reg := withShuffle(reverseShuffle)
	gameID, players, teamA, teamB := reachPlay(t, reg, "first", "second")
	describerA := players[0].Player.ID
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg.now = func() time.Time { return now }
	if _, err := reg.StartTurn(gameID, describerA); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	stored := reg.Get(gameID)
	restrictedID := stored.CurrentEntry.ID
	if _, err := reg.Penalty(gameID, describerA); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	if _, err := reg.GotIt(gameID, describerA, ""); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	reg.ExpireTurns(now.Add(defaultTurnDuration + time.Second))
	stored = reg.Get(gameID)
	if stored.activeTeamID() != teamB {
		t.Fatalf("active team = %q, want %q", stored.activeTeamID(), teamB)
	}
	describerB := stored.DescriberID
	if _, err := reg.StartTurn(gameID, describerB); err != nil {
		t.Fatalf("StartTurn team B: %v", err)
	}
	stored = reg.Get(gameID)
	if stored.CurrentEntry == nil || stored.CurrentEntry.ID != restrictedID {
		t.Fatalf("team B did not draw restricted Entry %q", restrictedID)
	}
	reg.ExpireTurns(now.Add(2*defaultTurnDuration + time.Second))
	stored = reg.Get(gameID)
	if stored.activeTeamID() != teamA {
		t.Fatalf("active team = %q, want %q", stored.activeTeamID(), teamA)
	}
	describerA = stored.DescriberID
	if _, err := reg.StartTurn(gameID, describerA); err != nil {
		t.Fatalf("StartTurn team A: %v", err)
	}
	stored = reg.Get(gameID)
	if stored.CurrentEntry != nil {
		t.Fatalf("team A drew Entry %q but should be blocked by restriction", stored.CurrentEntry.ID)
	}
	if !hatHasEntryID(stored, restrictedID) {
		t.Fatalf("restricted Entry left the Hat while team A could not draw it")
	}
	_ = teamA
}

//nolint:cyclop // one scenario walks penalty, rotation, and draw restriction together
func TestFFAPenaltyRestrictionBlocksPenalizerDescriber(t *testing.T) {
	t.Parallel()
	reg := withShuffle(reverseShuffle)
	gameID, players := reachFFAPlay(t, reg, []string{"Mara", "Theo"}, "first", "second")
	penalizer := players[0].Player.ID
	other := players[1].Player.ID
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg.now = func() time.Time { return now }
	if _, err := reg.StartTurn(gameID, penalizer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	stored := reg.Get(gameID)
	restrictedID := stored.CurrentEntry.ID
	if _, err := reg.Penalty(gameID, penalizer); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	if _, err := reg.GotIt(gameID, penalizer, other); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	reg.ExpireTurns(now.Add(defaultTurnDuration + time.Second))
	stored = reg.Get(gameID)
	if stored.DescriberID != other {
		t.Fatalf("Describer = %q, want %q", stored.DescriberID, other)
	}
	if _, err := reg.StartTurn(gameID, other); err != nil {
		t.Fatalf("StartTurn other: %v", err)
	}
	stored = reg.Get(gameID)
	if stored.CurrentEntry == nil || stored.CurrentEntry.ID != restrictedID {
		t.Fatalf("other Player did not draw restricted Entry %q", restrictedID)
	}
	reg.ExpireTurns(now.Add(2*defaultTurnDuration + time.Second))
	stored = reg.Get(gameID)
	if stored.DescriberID != penalizer {
		t.Fatalf("Describer = %q, want penalizer %q", stored.DescriberID, penalizer)
	}
	if _, err := reg.StartTurn(gameID, penalizer); err != nil {
		t.Fatalf("StartTurn penalizer: %v", err)
	}
	stored = reg.Get(gameID)
	if stored.CurrentEntry != nil {
		t.Fatalf("penalizer drew Entry but should be restricted from %q", restrictedID)
	}
}

func TestPenaltyOnLastHatEntryDoesNotEndRound(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "only")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	res, err := reg.Penalty(gameID, players[0].Player.ID)
	if err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	if res.Boundary != gotItContinue {
		t.Fatalf("boundary = %v, want continue (Entry in Penalty hold)", res.Boundary)
	}
	if res.Scores[teamA] != -1 {
		t.Fatalf("score = %d, want -1", res.Scores[teamA])
	}
}

func TestPenaltyThenGotItCoexist(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.Penalty(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	res, err := reg.GotIt(gameID, players[0].Player.ID, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if res.Boundary != gotItContinue {
		t.Fatalf("boundary = %v, want continue (penalized Entry still in hold)", res.Boundary)
	}
	if res.Scores[teamA] != 0 {
		t.Fatalf("score = %d, want 0 (-1 penalty +1 got it)", res.Scores[teamA])
	}
	stored := reg.Get(gameID)
	if len(stored.PenaltyHold) != 1 {
		t.Fatalf("PenaltyHold = %d, want 1 mid-Turn", len(stored.PenaltyHold))
	}
}

func TestPenaltyRejectsNonDescriber(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	_, err := reg.Penalty(gameID, players[1].Player.ID)
	if err == nil {
		t.Fatal("Penalty by non-describer succeeded, want error")
	}
}

func TestPenaltyRejectsWhenNoInHandEntryAfterLastHatEntryPenalized(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "only")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.Penalty(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("first Penalty: %v", err)
	}
	_, err := reg.Penalty(gameID, players[0].Player.ID)
	var cmdErr commandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != "TURN_NOT_ACTIVE" {
		t.Fatalf("second Penalty = %v, want TURN_NOT_ACTIVE", err)
	}
}

func TestPenaltyRejectsWithoutActiveEntry(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie")
	_, err := reg.Penalty(gameID, players[0].Player.ID)
	var cmdErr commandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != "TURN_NOT_ACTIVE" {
		t.Fatalf("Penalty without active Turn = %v, want TURN_NOT_ACTIVE", err)
	}
}
