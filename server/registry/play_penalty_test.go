package registry

import (
	"errors"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

func hatHasEntryID(game *domain.Game, id string) bool {
	for _, e := range game.Hat {
		if e.ID == id {
			return true
		}
	}
	return false
}

func holdHasEntryID(game *domain.Game, id string) bool {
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
	expireAndConfirmTurn(t, reg, gameID, now.Add(domain.DefaultTurnDuration+time.Second))
	stored = reg.Get(gameID)
	if len(stored.PenaltyHold) != 0 {
		t.Fatalf("PenaltyHold = %d after turn end, want 0", len(stored.PenaltyHold))
	}
	if !hatHasEntryID(stored, penalizedID) {
		t.Fatalf("penalized Entry %q not merged into Hat", penalizedID)
	}
}

// TestPenalizedEntryRedrawableByPenalizingUnit asserts the ADR 0018 turn-scoped rule: a penalized
// Entry re-enters the Hat unrestricted on Turn close, so the unit that penalized it can draw it
// again on a later Turn (no cross-Turn restriction).
func TestPenalizedEntryRedrawableByPenalizingUnit(t *testing.T) {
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
	penalizedID := stored.CurrentEntry.ID
	if _, err := reg.Penalty(gameID, describerA); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	if _, err := reg.GotIt(gameID, describerA, ""); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	// Team A's Turn ends; the penalized Entry merges back into the Hat unrestricted.
	expireAndConfirmTurn(t, reg, gameID, now.Add(domain.DefaultTurnDuration+time.Second))
	stored = reg.Get(gameID)
	if stored.ActiveTeamID() != teamB {
		t.Fatalf("active team = %q, want %q", stored.ActiveTeamID(), teamB)
	}
	if !hatHasEntryID(stored, penalizedID) {
		t.Fatalf("penalized Entry %q not returned to the Hat", penalizedID)
	}
	// Team B times out without touching the Hat's draw order via GotIt; the penalized Entry stays.
	describerB := stored.DescriberID
	if _, err := reg.StartTurn(gameID, describerB); err != nil {
		t.Fatalf("StartTurn team B: %v", err)
	}
	expireAndConfirmTurn(t, reg, gameID, now.Add(2*domain.DefaultTurnDuration+time.Second))
	stored = reg.Get(gameID)
	if stored.ActiveTeamID() != teamA {
		t.Fatalf("active team = %q, want %q (rotation back to penalizer)", stored.ActiveTeamID(), teamA)
	}
	// The penalizing team is active again and CAN draw an Entry — nothing is restricted from it.
	describerA = stored.DescriberID
	if _, err := reg.StartTurn(gameID, describerA); err != nil {
		t.Fatalf("StartTurn team A: %v", err)
	}
	stored = reg.Get(gameID)
	if stored.CurrentEntry == nil {
		t.Fatal("team A drew nothing, but a penalized Entry must be redrawable by the penalizing unit")
	}
}

// TestPenalizingUnitDrawsReturnedEntryDirectly is the focused regression for the reported bug: a
// penalized Entry back in the Hat is drawable by the unit that penalized it, so hitting the last
// Entry does not spuriously enter a drawable-empty recap. Directly seeds the Hat (like the deleted
// restricted-only test) but now asserts the Turn continues.
func TestPenalizingUnitDrawsReturnedEntryDirectly(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "seed")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	stored := reg.Get(gameID)
	// A drawable Entry in hand and, in the Hat, only an Entry the active unit itself penalized
	// earlier (returned unrestricted, ADR 0018). Got it must draw it, not enter recap.
	stored.CurrentEntry = &domain.HatEntry{ID: "d1", Text: "drawable"}
	stored.Hat = []domain.HatEntry{{ID: "p1", Text: "was penalized by this unit"}}
	res, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if res.Boundary != domain.GotItContinue {
		t.Fatalf("boundary = %v, want continue (penalized Entry drawable by penalizing unit)", res.Boundary)
	}
	stored = reg.Get(gameID)
	if stored.CurrentEntry == nil || stored.CurrentEntry.ID != "p1" {
		t.Fatalf("in-hand Entry = %v, want p1 drawn from the Hat", stored.CurrentEntry)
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
	if res.Boundary != domain.GotItEnterRecap {
		t.Fatalf("boundary = %v, want recap (Hat empty, Entry in Penalty hold)", res.Boundary)
	}
	if res.Scores[teamA] != -1 {
		t.Fatalf("score = %d, want -1", res.Scores[teamA])
	}
	stored := reg.Get(gameID)
	if stored.Phase != domain.PhaseRecap {
		t.Fatal("expected recap when last Entry penalized with only Penalty hold remaining")
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Boundary != domain.GotItContinue {
		t.Fatalf("confirm boundary = %v, want continue", confirmed.Boundary)
	}
	stored = reg.Get(gameID)
	if stored.Round != 1 || !stored.IntermissionUntil.IsZero() {
		t.Fatalf("Round ended early: round=%d intermission=%v", stored.Round, stored.IntermissionUntil)
	}
	if len(stored.Hat) != 1 {
		t.Fatalf("Hat = %d after confirm, want 1 (penalized Entry merged)", len(stored.Hat))
	}
	if stored.ActiveTeamID() != teamB {
		t.Fatalf("active team = %q, want %q (rotation advanced)", stored.ActiveTeamID(), teamB)
	}
}

// TestHatEmptyEndsRoundAfterPenalty asserts that a penalized Entry returned unrestricted (ADR 0018)
// is drawable by the penalizing unit, so emptying the Hat ends the Round normally — no spurious
// drawable-empty rotation. Mirrors localEngine.test.ts "empties the hat and ends the round even
// after a penalty".
//
//nolint:cyclop // walks the empty-Hat boundary through recap and confirm
func TestHatEmptyEndsRoundAfterPenalty(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "drawable", "returned")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	// A drawable Entry in hand and, in the Hat, only an Entry this unit penalized earlier — returned
	// unrestricted (ADR 0018). Got it draws it (Turn continues), and getting it too empties the Hat,
	// ending the Round: no spurious drawable-empty rotation.
	stored := reg.Get(gameID)
	stored.CurrentEntry = &domain.HatEntry{ID: "d1", Text: "drawable"}
	stored.Hat = []domain.HatEntry{{ID: "p1", Text: "returned after penalty"}}

	res, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if res.Boundary != domain.GotItContinue {
		t.Fatalf("boundary = %v, want continue (penalized Entry drawable by this unit)", res.Boundary)
	}
	stored = reg.Get(gameID)
	if stored.CurrentEntry == nil || stored.CurrentEntry.ID != "p1" {
		t.Fatalf("in-hand Entry = %v, want p1", stored.CurrentEntry)
	}

	// Getting the last Entry now empties the Hat — the Round must advance, not rotate within it.
	// Emptying via Got it while the clock runs carries leftover time into the next Round (ADR 0016).
	res, err = reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt (last): %v", err)
	}
	if res.Boundary != domain.GotItEnterRecap {
		t.Fatalf("boundary = %v, want recap (Hat empty)", res.Boundary)
	}
	if res.PendingBoundary != domain.GotItRoundEnded {
		t.Fatalf("pending boundary = %v, want roundEnded (Hat genuinely empty)", res.PendingBoundary)
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Boundary != domain.GotItRoundCarry {
		t.Fatalf("confirm boundary = %v, want roundCarry (Round advanced)", confirmed.Boundary)
	}
	stored = reg.Get(gameID)
	if stored.Round != 2 {
		t.Fatalf("Round = %d after confirm, want 2 (Round advanced, not a spurious rotation)", stored.Round)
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
	if res.Boundary != domain.GotItEnterRecap {
		t.Fatalf("boundary = %v, want recap", res.Boundary)
	}
	if res.Scores[teamA] != 0 {
		t.Fatalf("score = %d, want 0 (-1 penalty +1 got it)", res.Scores[teamA])
	}
	stored := reg.Get(gameID)
	if stored.Phase != domain.PhaseRecap {
		t.Fatal("expected recap when Hat exhausted with Penalty hold remaining")
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describerA)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Boundary != domain.GotItContinue {
		t.Fatalf("confirm boundary = %v, want continue", confirmed.Boundary)
	}
	stored = reg.Get(gameID)
	if len(stored.Hat) != 1 {
		t.Fatalf("Hat = %d, want 1 (penalized Entry merged)", len(stored.Hat))
	}
	if stored.ActiveTeamID() != teamB {
		t.Fatalf("active team = %q, want %q", stored.ActiveTeamID(), teamB)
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
	if res.Boundary != domain.GotItEnterRecap {
		t.Fatalf("boundary = %v, want recap", res.Boundary)
	}
	if res.Scores[teamA] != 0 {
		t.Fatalf("score = %d, want 0 (-1 penalty +1 got it)", res.Scores[teamA])
	}
	stored := reg.Get(gameID)
	if stored.Phase != domain.PhaseRecap {
		t.Fatal("expected recap after Hat drawable-empty with Penalty hold")
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Boundary != domain.GotItContinue {
		t.Fatalf("confirm boundary = %v, want continue", confirmed.Boundary)
	}
	stored = reg.Get(gameID)
	if len(stored.Hat) != 1 {
		t.Fatalf("Hat = %d, want 1 (penalized Entry merged)", len(stored.Hat))
	}
	if stored.ActiveTeamID() != teamB {
		t.Fatalf("active team = %q, want %q after recap confirm", stored.ActiveTeamID(), teamB)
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
	if stored.Phase != domain.PhaseRecap {
		t.Fatal("Turn should enter recap after penalizing the last Hat Entry")
	}
	_, err := reg.Penalty(gameID, describer)
	var cmdErr domain.CommandError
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
	var cmdErr domain.CommandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != "TURN_NOT_ACTIVE" {
		t.Fatalf("Penalty without active Turn = %v, want TURN_NOT_ACTIVE", err)
	}
}
