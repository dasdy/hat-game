package main

import "testing"

// TestGotItRevealsGuessedTextPublicly asserts the guessed-this-Turn reveal (issue 73): a Got it
// exposes the guessed Entry's text to every recipient's snapshot (public — a guessed Entry is no
// longer secret), while a guesser still never receives the in-hand Entry (ADR 0002). A Penalty is
// not a guess and never extends the list.
//
//nolint:cyclop // sequential privacy assertions across snapshot recipients read as one scenario
func TestGotItRevealsGuessedTextPublicly(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "one", "two", "three")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	guesser := players[1].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	// The in-hand Entry is visible only in the Describer's scoped snapshot (ADR 0002).
	dSnap, ok := reg.ScopedSnapshot(gameID, describer)
	if !ok || dSnap.Turn == nil || dSnap.Turn.Entry == nil {
		t.Fatalf("describer snapshot missing in-hand Entry")
	}
	inHand := dSnap.Turn.Entry.Text

	// Before any Got it, no guessed words are exposed to anyone.
	gSnap, _ := reg.ScopedSnapshot(gameID, guesser)
	if len(gSnap.TurnGuessed) != 0 {
		t.Fatalf("guesser TurnGuessed = %v, want empty before Got it", gSnap.TurnGuessed)
	}

	got, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if got.GuessedText != inHand {
		t.Fatalf("GuessedText = %q, want %q", got.GuessedText, inHand)
	}

	// The guessed word is public: a guesser's snapshot carries it, but never the new in-hand Entry.
	gSnap, _ = reg.ScopedSnapshot(gameID, guesser)
	if len(gSnap.TurnGuessed) != 1 || gSnap.TurnGuessed[0] != inHand {
		t.Fatalf("guesser TurnGuessed = %v, want [%q]", gSnap.TurnGuessed, inHand)
	}
	if gSnap.Turn != nil && gSnap.Turn.Entry != nil {
		t.Fatalf("guesser snapshot leaked in-hand Entry: %+v", gSnap.Turn.Entry)
	}

	// A Penalty is not a guess and must not extend the guessed list.
	if _, err := reg.Penalty(gameID, describer); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	gSnap, _ = reg.ScopedSnapshot(gameID, guesser)
	if len(gSnap.TurnGuessed) != 1 {
		t.Fatalf("after Penalty guesser TurnGuessed = %v, want unchanged len 1", gSnap.TurnGuessed)
	}
}

// TestTurnEventPayloadGuessedTextPublic asserts the live entryGuessed fan-out splits the two
// Entry-bearing fields correctly (issue 73, ADR 0002): guessedText (the already-revealed guessed
// word) reaches every recipient, while the in-hand Entry overlay is attached only for the Describer.
// An empty guessedText (turnStarted / entryPenalized) is omitted.
func TestTurnEventPayloadGuessedTextPublic(t *testing.T) {
	t.Parallel()
	turn := turnWire{Phase: "inProgress", TeamID: "t1", DescriberID: "p1"}
	next := &entryWire{ID: "e2", Text: "secret-next"}

	guesser, isMap := turnEventPayload(turn, 3, map[string]int{"t1": 1}, 1, next, "revealed",
		RecipientView{Perspective: PerspectiveGuesser}).(map[string]any)
	if !isMap {
		t.Fatalf("guesser payload is not a map")
	}
	if guesser["guessedText"] != "revealed" {
		t.Fatalf("guesser guessedText = %v, want \"revealed\"", guesser["guessedText"])
	}
	if gt, _ := guesser["turn"].(turnWire); gt.Entry != nil {
		t.Fatalf("guesser payload leaked in-hand Entry: %+v", gt.Entry)
	}

	describer, isMap := turnEventPayload(turn, 3, map[string]int{"t1": 1}, 1, next, "revealed",
		RecipientView{Perspective: PerspectiveDescriber}).(map[string]any)
	if !isMap {
		t.Fatalf("describer payload is not a map")
	}
	if dt, _ := describer["turn"].(turnWire); dt.Entry == nil || dt.Entry.Text != "secret-next" {
		t.Fatalf("describer payload missing in-hand Entry")
	}

	empty, isMap := turnEventPayload(turn, 3, nil, 0, nil, "",
		RecipientView{Perspective: PerspectiveGuesser}).(map[string]any)
	if !isMap {
		t.Fatalf("empty payload is not a map")
	}
	if _, present := empty["guessedText"]; present {
		t.Fatalf("empty guessedText should be omitted from the payload")
	}
}
