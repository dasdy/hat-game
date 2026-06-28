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
	if !reg.Get(gameID).InRecap {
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
	if !reg.Get(gameID).InRecap {
		t.Fatal("expected recap after timeout")
	}
	transitions := reg.ExpireRecaps(expireAt.Add(defaultRecapDuration + time.Second))
	if len(transitions) != 1 {
		t.Fatalf("ExpireRecaps = %d, want 1", len(transitions))
	}
	if reg.Get(gameID).InRecap {
		t.Fatal("recap still active after auto-confirm")
	}
	if reg.Get(gameID).activeTeamID() != teamB {
		t.Fatalf("active team = %q, want %q", reg.Get(gameID).activeTeamID(), teamB)
	}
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
	if !reg.Get(gameID).InRecap {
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
