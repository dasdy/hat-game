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
	useHardPenalty(t, reg, gameID)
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
	useHardPenalty(t, reg, gameID)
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
	useHardPenalty(t, reg, gameID)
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
	useHardPenalty(t, reg, gameID)
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	stored := reg.Get(gameID)
	penalizedID := stored.CurrentEntry.ID
	if _, err := reg.Penalty(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	expireAndConfirmTurn(t, reg, gameID, now.Add(defaultTurnDuration+time.Second))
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
	useHardPenalty(t, reg, gameID)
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
	expireAndConfirmTurn(t, reg, gameID, now.Add(defaultTurnDuration+time.Second))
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
	expireAndConfirmTurn(t, reg, gameID, now.Add(2*defaultTurnDuration+time.Second))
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
	useHardPenalty(t, reg, gameID)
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
	expireAndConfirmTurn(t, reg, gameID, now.Add(defaultTurnDuration+time.Second))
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
	expireAndConfirmTurn(t, reg, gameID, now.Add(2*defaultTurnDuration+time.Second))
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

//nolint:cyclop // asserts penalty on last Entry enters recap without ending Round
func TestPenaltyOnLastHatEntryDoesNotEndRound(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, teamB := reachPlay(t, reg, "only")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	res, err := reg.Penalty(gameID, describer)
	if err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	if res.Boundary != gotItEnterRecap {
		t.Fatalf("boundary = %v, want recap (Hat empty, Entry in Penalty hold)", res.Boundary)
	}
	if res.Scores[teamA] != -1 {
		t.Fatalf("score = %d, want -1", res.Scores[teamA])
	}
	stored := reg.Get(gameID)
	if stored.Phase != PhaseRecap {
		t.Fatal("expected recap when last Entry penalized with only Penalty hold remaining")
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Boundary != gotItContinue {
		t.Fatalf("confirm boundary = %v, want continue", confirmed.Boundary)
	}
	stored = reg.Get(gameID)
	if stored.Round != 1 || !stored.IntermissionUntil.IsZero() {
		t.Fatalf("Round ended early: round=%d intermission=%v", stored.Round, stored.IntermissionUntil)
	}
	if len(stored.Hat) != 1 {
		t.Fatalf("Hat = %d after confirm, want 1 (penalized Entry merged)", len(stored.Hat))
	}
	if stored.activeTeamID() != teamB {
		t.Fatalf("active team = %q, want %q (rotation advanced)", stored.activeTeamID(), teamB)
	}
}

// TestRestrictedOnlyHatRotatesNotRoundEnd covers the drawable-empty boundary where the Hat still
// holds an Entry restricted from the active unit (ADR 0009): the opposing unit can still draw it,
// so the Turn rotates instead of ending the Round. The provisional pending boundary must already
// say continue (not roundEnded) so recap does not mislabel it. Mirrors the Local engine
// (localEngine.test.ts "enters recap when hat has only restricted entries…, then rotates").
//
//nolint:cyclop // walks the drawable-empty boundary through recap and confirm
func TestRestrictedOnlyHatRotatesNotRoundEnd(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _, teamA, teamB := reachPlay(t, reg, "drawable", "restricted")
	useHardPenalty(t, reg, gameID)
	stored := reg.Get(gameID)
	describer := stored.DescriberID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	// Craft the boundary: a drawable Entry in hand, and the only Hat Entry restricted from the
	// active unit so drawEntry finds nothing to draw next.
	stored = reg.Get(gameID)
	activeUnit := stored.activeTeamID()
	opposingUnit := teamB
	if activeUnit == teamB {
		opposingUnit = teamA
	}
	stored.CurrentEntry = &hatEntry{ID: "d1", Text: "drawable"}
	stored.Hat = []hatEntry{{ID: "r1", Text: "restricted", RestrictedFromUnitID: activeUnit}}

	res, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if res.Boundary != gotItEnterRecap {
		t.Fatalf("boundary = %v, want recap (Hat drawable-empty)", res.Boundary)
	}
	if res.PendingBoundary != gotItContinue {
		t.Fatalf("pending boundary = %v, want continue (Entry still drawable by opposing unit)", res.PendingBoundary)
	}
	if stored.RecapPendingBoundary != gotItContinue {
		t.Fatalf("stored pending = %v, want continue", stored.RecapPendingBoundary)
	}

	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Boundary != gotItContinue {
		t.Fatalf("confirm boundary = %v, want continue (rotate, Round not over)", confirmed.Boundary)
	}
	stored = reg.Get(gameID)
	if stored.Round != 1 || !stored.IntermissionUntil.IsZero() {
		t.Fatalf("Round ended early: round=%d intermission=%v", stored.Round, stored.IntermissionUntil)
	}
	if stored.activeTeamID() != opposingUnit {
		t.Fatalf("active unit = %q, want rotation to opposing unit %q", stored.activeTeamID(), opposingUnit)
	}
	if len(stored.Hat) != 1 {
		t.Fatalf("Hat = %d after confirm, want 1 (restricted Entry still in play)", len(stored.Hat))
	}
}

//nolint:cyclop // walks Penalty-hold recap entry through confirm
func TestGotItLastEntryWithPenaltyHoldEntersRecap(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, teamB := reachPlay(t, reg, "first", "second")
	useHardPenalty(t, reg, gameID)
	describerA := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describerA); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.Penalty(gameID, describerA); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	res, err := reg.GotIt(gameID, describerA, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if res.Boundary != gotItEnterRecap {
		t.Fatalf("boundary = %v, want recap", res.Boundary)
	}
	if res.Scores[teamA] != 0 {
		t.Fatalf("score = %d, want 0 (-1 penalty +1 got it)", res.Scores[teamA])
	}
	stored := reg.Get(gameID)
	if stored.Phase != PhaseRecap {
		t.Fatal("expected recap when Hat exhausted with Penalty hold remaining")
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describerA)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Boundary != gotItContinue {
		t.Fatalf("confirm boundary = %v, want continue", confirmed.Boundary)
	}
	stored = reg.Get(gameID)
	if len(stored.Hat) != 1 {
		t.Fatalf("Hat = %d, want 1 (penalized Entry merged)", len(stored.Hat))
	}
	if stored.activeTeamID() != teamB {
		t.Fatalf("active team = %q, want %q", stored.activeTeamID(), teamB)
	}
}

//nolint:cyclop // walks Penalty-hold recap entry through confirm
func TestPenaltyThenGotItCoexist(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.Penalty(gameID, describer); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	res, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if res.Boundary != gotItEnterRecap {
		t.Fatalf("boundary = %v, want recap", res.Boundary)
	}
	if res.Scores[teamA] != 0 {
		t.Fatalf("score = %d, want 0 (-1 penalty +1 got it)", res.Scores[teamA])
	}
	stored := reg.Get(gameID)
	if stored.Phase != PhaseRecap {
		t.Fatal("expected recap after Hat drawable-empty with Penalty hold")
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Boundary != gotItContinue {
		t.Fatalf("confirm boundary = %v, want continue", confirmed.Boundary)
	}
	stored = reg.Get(gameID)
	if len(stored.Hat) != 1 {
		t.Fatalf("Hat = %d, want 1 (penalized Entry merged)", len(stored.Hat))
	}
	if stored.activeTeamID() != teamB {
		t.Fatalf("active team = %q, want %q after recap confirm", stored.activeTeamID(), teamB)
	}
}

func TestPenaltyRejectsNonDescriber(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	before := reg.Get(gameID)
	if before.CurrentEntry == nil {
		t.Fatal("StartTurn did not draw an Entry")
	}
	entryID := before.CurrentEntry.ID

	_, err := reg.Penalty(gameID, players[1].Player.ID)
	assertCommandError(t, err, "NOT_DESCRIBER")

	after := reg.Get(gameID)
	if after.CurrentEntry == nil || after.CurrentEntry.ID != entryID {
		t.Fatal("rejected Penalty by non-describer changed the in-hand Entry")
	}
	if len(after.PenaltyHold) != 0 {
		t.Fatalf("penalty hold = %d, want 0 after rejected Penalty", len(after.PenaltyHold))
	}
	if after.Scores[teamA] != 0 {
		t.Fatalf("score after rejected Penalty = %d, want 0", after.Scores[teamA])
	}
}

func TestPenaltyRejectsAfterTurnEndsFromLastEntryPenalized(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "only")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.Penalty(gameID, describer); err != nil {
		t.Fatalf("first Penalty: %v", err)
	}
	stored := reg.Get(gameID)
	if stored.Phase != PhaseRecap {
		t.Fatal("Turn should enter recap after penalizing the last Hat Entry")
	}
	_, err := reg.Penalty(gameID, describer)
	var cmdErr commandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != "TURN_NOT_ACTIVE" {
		t.Fatalf("second Penalty during recap = %v, want TURN_NOT_ACTIVE", err)
	}
}

func TestPenaltyRejectsWithoutActiveEntry(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie")
	useHardPenalty(t, reg, gameID)
	_, err := reg.Penalty(gameID, players[0].Player.ID)
	var cmdErr commandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != "TURN_NOT_ACTIVE" {
		t.Fatalf("Penalty without active Turn = %v, want TURN_NOT_ACTIVE", err)
	}
}
