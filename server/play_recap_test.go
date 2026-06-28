package main

import (
	"testing"
	"time"
)

func TestTurnTimeoutEntersRecapWithoutRotation(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	expireAndConfirmTurn(t, reg, gameID, now.Add(defaultTurnDuration+time.Second))
	stored := reg.Get(gameID)
	if stored.activeTeamID() != teamB {
		t.Fatalf("active team = %q, want %q after recap confirm", stored.activeTeamID(), teamB)
	}
	_ = teamA
}

func TestRecapReviseGotToPenaltyRecomputesScore(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if reg.Get(gameID).Phase != PhaseRecap {
		t.Fatal("expected recap after last GotIt")
	}
	_, err := reg.ReviseTurnOutcome(gameID, describer, []turnLogRevisionCmd{
		{EntryID: reg.Get(gameID).TurnLog[0].EntryID, Outcome: turnOutcomePenalty},
	})
	if err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Scores[teamA] != -1 {
		t.Fatalf("score after penalty toggle = %d, want -1", confirmed.Scores[teamA])
	}
}

func TestFFARecapReviseGuesser(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players := reachFFAPlay(t, reg, []string{"Mara", "Theo"}, "word")
	mara, theo := players[0].Player.ID, players[1].Player.ID
	if _, err := reg.StartTurn(gameID, mara); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.GotIt(gameID, mara, theo); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	entryID := reg.Get(gameID).TurnLog[0].EntryID
	if _, err := reg.ReviseTurnOutcome(gameID, mara, []turnLogRevisionCmd{
		{EntryID: entryID, Outcome: turnOutcomeGot, GuesserID: mara},
	}); err == nil {
		t.Fatal("expected invalid credit when guesser is Describer")
	}
	if _, err := reg.ReviseTurnOutcome(gameID, mara, []turnLogRevisionCmd{
		{EntryID: entryID, Outcome: turnOutcomeGot, GuesserID: theo},
	}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, mara)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Scores[mara] != 2 || confirmed.Scores[theo] != 1 {
		t.Fatalf("scores = mara:%d theo:%d, want 2/1", confirmed.Scores[mara], confirmed.Scores[theo])
	}
}

func TestRecapTimeoutAutoConfirms(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	expireAt := now.Add(defaultTurnDuration + time.Second)
	reg.ExpireTurns(expireAt)
	if reg.Get(gameID).Phase != PhaseRecap {
		t.Fatal("expected recap after timeout")
	}
	transitions := reg.ExpireRecaps(expireAt.Add(defaultRecapDuration + time.Second))
	if len(transitions) != 1 {
		t.Fatalf("ExpireRecaps = %d, want 1", len(transitions))
	}
	if reg.Get(gameID).inRecap() {
		t.Fatal("recap still active after auto-confirm")
	}
	if reg.Get(gameID).activeTeamID() != teamB {
		t.Fatalf("active team = %q, want %q", reg.Get(gameID).activeTeamID(), teamB)
	}
}

func TestTurnTimeoutWithPenaltiesEntersRecapBeforeHatEmpty(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck", "Tesla coil")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.Penalty(gameID, describer); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	stored := reg.Get(gameID)
	if len(stored.Hat) == 0 {
		t.Fatal("Hat should still have Entries after one Penalty on a three-Entry Hat")
	}
	transitions := reg.ExpireTurns(now.Add(defaultTurnDuration + time.Second))
	if len(transitions) != 1 {
		t.Fatalf("ExpireTurns = %d, want 1", len(transitions))
	}
	if reg.Get(gameID).Phase != PhaseRecap {
		t.Fatal("expected recap when Turn times out with Penalties and Hat not empty")
	}
}

//nolint:cyclop // walks Penalty-hold recap entry through confirm
func TestPenaltyHoldEntersRecapInsteadOfImmediateTurnEnd(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, teamB := reachPlay(t, reg, "only")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	res, err := reg.Penalty(gameID, describer)
	if err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	if res.Boundary != gotItEnterRecap {
		t.Fatalf("boundary = %v, want recap", res.Boundary)
	}
	stored := reg.Get(gameID)
	if stored.Phase != PhaseRecap {
		t.Fatal("expected recap when Hat drawable-empty with Penalty hold")
	}
	if stored.Phase == PhaseInProgress {
		t.Fatal("Turn should not stay active during recap")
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
		t.Fatalf("active team = %q, want %q after recap confirm", stored.activeTeamID(), teamB)
	}
	_ = teamA
}

//nolint:cyclop // walks round-boundary recap revision through confirm
func TestRoundBoundaryRecapRevisePenaltiesContinuesRound(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, teamB := reachPlay(t, reg, "first", "second")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	res, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt first: %v", err)
	}
	if res.Boundary != gotItContinue {
		t.Fatalf("first GotIt boundary = %v, want continue", res.Boundary)
	}
	res, err = reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt second: %v", err)
	}
	if res.Boundary != gotItEnterRecap {
		t.Fatalf("second GotIt boundary = %v, want recap", res.Boundary)
	}
	stored := reg.Get(gameID)
	if stored.RecapPendingBoundary != gotItRoundEnded {
		t.Fatalf("pending boundary = %v, want roundEnded", stored.RecapPendingBoundary)
	}
	revisions := make([]turnLogRevisionCmd, 0, len(stored.TurnLog))
	for _, row := range stored.TurnLog {
		revisions = append(revisions, turnLogRevisionCmd{
			EntryID: row.EntryID,
			Outcome: turnOutcomePenalty,
		})
	}
	if _, err = reg.ReviseTurnOutcome(gameID, describer, revisions); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	var confirmed confirmRecapResult
	confirmed, err = reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Boundary != gotItContinue {
		t.Fatalf("confirm boundary = %v, want continue (round not over)", confirmed.Boundary)
	}
	stored = reg.Get(gameID)
	if !stored.IntermissionUntil.IsZero() {
		t.Fatal("Round intermission should not start when penalized Entries return to Hat")
	}
	if len(stored.Hat) != 2 {
		t.Fatalf("Hat = %d after confirm, want 2 Entries back in Hat", len(stored.Hat))
	}
	if stored.activeTeamID() != teamB {
		t.Fatalf("active team = %q, want %q after recap confirm", stored.activeTeamID(), teamB)
	}
	if confirmed.Scores[teamA] != -2 {
		t.Fatalf("score = %d, want -2 after two Penalties", confirmed.Scores[teamA])
	}
}

//nolint:cyclop // walks restricted-only Hat through recap entry
func TestRestrictedOnlyHatEntersRecapImmediately(t *testing.T) {
	t.Parallel()
	reg := withShuffle(reverseShuffle)
	gameID, players, teamA, teamB := reachPlay(t, reg, "first", "second")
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
		t.Fatalf("boundary = %v, want recap when only restricted Entries remain", res.Boundary)
	}
	stored := reg.Get(gameID)
	if stored.Phase != PhaseRecap {
		t.Fatal("expected recap when Describer cannot draw any remaining Hat Entry")
	}
	if stored.Phase == PhaseInProgress {
		t.Fatal("Turn clock should stop when drawable Hat is exhausted")
	}
	if !stored.Deadline.IsZero() {
		t.Fatal("Turn deadline should be cleared on recap entry")
	}
	if len(stored.Hat) != 0 {
		t.Fatalf("Hat = %d before confirm, want 0 (restricted Entry in Penalty hold)", len(stored.Hat))
	}
	if len(stored.PenaltyHold) != 1 {
		t.Fatalf("PenaltyHold = %d, want 1 restricted Entry held", len(stored.PenaltyHold))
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
		t.Fatalf("Hat = %d after confirm, want 1 restricted Entry merged back", len(stored.Hat))
	}
	if reg.Get(gameID).activeTeamID() != teamB {
		t.Fatalf("active team = %q, want %q", reg.Get(gameID).activeTeamID(), teamB)
	}
	_ = teamA
}

func TestTurnRecapPayloadOmitsLogForNonDescriber(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Secret word")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	res, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if reg.Get(gameID).Phase != PhaseRecap {
		t.Fatal("expected recap after hat emptied")
	}
	if len(res.Log) == 0 || res.Log[0].Text == "" {
		t.Fatal("Describer log should include Entry text")
	}
	describerPayload := buildTurnRecapPayload(reg.Get(gameID), true)
	logRaw, ok := describerPayload["log"].([]turnLogEntryWire)
	if !ok || len(logRaw) == 0 || logRaw[0].Text == "" {
		t.Fatal("Describer payload log should include Entry text")
	}
	payload := buildTurnRecapPayload(reg.Get(gameID), false)
	if _, hasLog := payload["log"]; hasLog {
		t.Fatal("non-describer payload must not include log")
	}
}
