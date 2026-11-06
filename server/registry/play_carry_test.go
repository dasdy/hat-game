package registry

import (
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

// TestCarryOverKeepsLeftoverTime is the core issue-75 guarantee: when a unit empties the Hat
// mid-Turn on a non-final Round, the same unit carries only the time it had left into the next
// Round — the clock is continuous across the boundary, never reset to a full Turn (ADR 0016).
//
//nolint:cyclop // one scenario asserts the carry boundary, the leftover capture, and the resumed clock
func TestCarryOverKeepsLeftoverTime(t *testing.T) {
	t.Parallel()
	clock := time.Date(2026, 7, 5, 12, 0, 0, 0, time.UTC)
	reg := NewRegistry()
	reg.now = func() time.Time { return clock }
	gameID, players, teamA, _ := reachPlay(t, reg, "alpha", "beta")
	describer := players[0].Player.ID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	full := reg.Get(gameID).TurnDurations.ForRound(1)

	// Spend 15s of the Turn, then guess both Entries so the Hat empties with time to spare.
	clock = clock.Add(15 * time.Second)
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("first GotIt: %v", err)
	}
	second, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("second GotIt: %v", err)
	}
	if second.Boundary != domain.GotItEnterRecap {
		t.Fatalf("second GotIt boundary = %v, want enterRecap", second.Boundary)
	}
	confirmed := confirmRecapOK(t, reg, gameID, describer)
	if confirmed.Boundary != domain.GotItRoundCarry {
		t.Fatalf("confirm boundary = %v, want roundCarry", confirmed.Boundary)
	}

	stored := reg.Get(gameID)
	wantCarry := full - 15*time.Second
	if stored.CarryRemaining != wantCarry {
		t.Fatalf("carry remaining = %v, want leftover %v", stored.CarryRemaining, wantCarry)
	}
	if stored.Round != 2 || stored.ActiveTeamID() != teamA || stored.DescriberID != describer {
		t.Fatalf("carry-over changed unit/Round: round=%d team=%q describer=%q",
			stored.Round, stored.ActiveTeamID(), stored.DescriberID)
	}

	// Resume the carried Turn after a pause on the splash. The pause is not counted; the resumed
	// deadline is now + leftover, NOT now + a full Turn.
	clock = clock.Add(4 * time.Second)
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("resume StartTurn: %v", err)
	}
	stored = reg.Get(gameID)
	if want := clock.Add(wantCarry); !stored.Deadline.Equal(want) {
		t.Fatalf("resumed deadline = %v, want now+leftover %v (no full reset)", stored.Deadline, want)
	}
	if reset := clock.Add(full); stored.Deadline.Equal(reset) {
		t.Fatalf("resumed Turn was reset to a full clock (%v)", reset)
	}
	if stored.CarryRemaining != 0 {
		t.Fatalf("carry not consumed on resume: %v", stored.CarryRemaining)
	}
}

// TestCarryOverFinalRoundFinishes: emptying the Hat on the final Round finishes the Game — there is
// no next Round to carry into (ADR 0016).
func TestCarryOverFinalRoundFinishes(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _, _, _ := reachPlay(t, reg, "alpha") //nolint:dogsled // only the game id is needed here

	// Rounds 1 and 2 carry over to the same Describer; Round 3 has nothing to carry into.
	if res := playRoundToBoundary(t, reg, gameID); res.Boundary != domain.GotItRoundCarry {
		t.Fatalf("Round 1 boundary = %v, want roundCarry", res.Boundary)
	}
	if res := playRoundToBoundary(t, reg, gameID); res.Boundary != domain.GotItRoundCarry {
		t.Fatalf("Round 2 boundary = %v, want roundCarry", res.Boundary)
	}
	final := playRoundToBoundary(t, reg, gameID)
	if final.Boundary != domain.GotItFinished {
		t.Fatalf("Round 3 boundary = %v, want finished", final.Boundary)
	}
	if reg.Get(gameID).Stage != domain.StageFinished {
		t.Fatalf("stage = %v, want finished", reg.Get(gameID).Stage)
	}
}

// TestCarryOverBlockedByHeldEntryHardMode: in Hard penalty mode a penalized Entry sits in Penalty
// hold outside the Hat, so a Turn that guessed everything else cannot "empty" the Hat and trigger an
// early carry-over — the held Entry re-enters on confirm and rotation advances normally (ADR 0016).
func TestCarryOverBlockedByHeldEntryHardMode(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, teamB := reachPlay(t, reg, "alpha", "beta")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	// Penalize the first Entry (moves to the hold), then guess the second so the Hat is drawable-empty.
	if _, err := reg.Penalty(gameID, describer); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	res, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if res.Boundary != domain.GotItEnterRecap {
		t.Fatalf("GotIt boundary = %v, want enterRecap (held Entry keeps the Turn closing)", res.Boundary)
	}

	confirmed := confirmRecapOK(t, reg, gameID, describer)
	if confirmed.Boundary != domain.GotItContinue {
		t.Fatalf("confirm boundary = %v, want continue (held Entry re-enters, no round end)", confirmed.Boundary)
	}
	stored := reg.Get(gameID)
	if stored.Round != 1 {
		t.Fatalf("Round advanced despite a held Entry: round=%d", stored.Round)
	}
	if stored.CarryRemaining != 0 {
		t.Fatalf("carry armed despite a held Entry: %v", stored.CarryRemaining)
	}
	if stored.ActiveTeamID() != teamB {
		t.Fatalf("rotation did not advance to the next unit: team=%q, want %q", stored.ActiveTeamID(), teamB)
	}
	_ = teamA
}

// The two TestPerRoundTurnLengths* tests pin the Round-boundary paths when the Rounds have
// different Turn lengths (issue 85, ADR 0016). A hatEmpty carry resumes the same unit on its
// leftover, never re-armed from the new Round's (longer) length; a timeout-ended Round hands the
// next unit the next Round's own full length.
func TestPerRoundTurnLengthsHatEmptyCarryKeepsLeftover(t *testing.T) {
	t.Parallel()
	clock := time.Date(2026, 11, 6, 12, 0, 0, 0, time.UTC)
	reg := NewRegistry()
	reg.now = func() time.Time { return clock }
	gameID, players, _, _ := reachPlay(t, reg, "alpha", "beta")
	reg.Get(gameID).TurnDurations = domain.TurnDurations{30 * time.Second, 90 * time.Second, 45 * time.Second}
	describer := players[0].Player.ID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if want := clock.Add(30 * time.Second); !reg.Get(gameID).Deadline.Equal(want) {
		t.Fatalf("Round 1 deadline = %v, want Round 1's 30s %v", reg.Get(gameID).Deadline, want)
	}
	clock = clock.Add(10 * time.Second)
	for range 2 {
		if _, err := reg.GotIt(gameID, describer, ""); err != nil {
			t.Fatalf("GotIt: %v", err)
		}
	}
	if confirmed := confirmRecapOK(t, reg, gameID, describer); confirmed.Boundary != domain.GotItRoundCarry {
		t.Fatalf("confirm boundary = %v, want roundCarry", confirmed.Boundary)
	}
	if stored := reg.Get(gameID); stored.Round != 2 || stored.CarryRemaining != 20*time.Second {
		t.Fatalf("after carry round=%d carry=%v, want Round 2 with 20s", stored.Round, stored.CarryRemaining)
	}

	clock = clock.Add(4 * time.Second)
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("resume StartTurn: %v", err)
	}
	if want := clock.Add(20 * time.Second); !reg.Get(gameID).Deadline.Equal(want) {
		t.Fatalf("resumed deadline = %v, want now+leftover %v, not Round 2's 90s", reg.Get(gameID).Deadline, want)
	}
}

func TestPerRoundTurnLengthsTimeoutEndTakesNextRoundLength(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 11, 6, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, teamB := reachPlay(t, reg, "alpha", "beta")
	reg.Get(gameID).TurnDurations = domain.TurnDurations{90 * time.Second, 30 * time.Second, 45 * time.Second}

	if res := reachRoundIntermission(t, reg, gameID, ""); res.Boundary != domain.GotItRoundEnded {
		t.Fatalf("Round 1 boundary = %v, want roundEnded", res.Boundary)
	}
	if _, err := reg.StartNextRound(gameID); err != nil {
		t.Fatalf("StartNextRound: %v", err)
	}
	stored := reg.Get(gameID)
	if stored.Round != 2 || stored.ActiveTeamID() != teamB || stored.CarryRemaining != 0 {
		t.Fatalf("after timeout end round=%d team=%q carry=%v, want Round 2, next unit, no carry",
			stored.Round, stored.ActiveTeamID(), stored.CarryRemaining)
	}
	if _, err := reg.StartTurn(gameID, players[2].Player.ID); err != nil {
		t.Fatalf("Round 2 StartTurn: %v", err)
	}
	if want := now.Add(30 * time.Second); !reg.Get(gameID).Deadline.Equal(want) {
		t.Fatalf("Round 2 deadline = %v, want Round 2's 30s %v", reg.Get(gameID).Deadline, want)
	}
}
