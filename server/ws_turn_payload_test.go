package main

// turnEventPayload builds the turnStarted/turnContinued payload at the transport boundary,
// so its scoping test lives with it rather than with the registry.

import (
	"testing"

	"github.com/dasdy/hat-game/server/registry"
)

// TestTurnEventPayloadGuessedTextPublic asserts the live entryGuessed fan-out splits the two
// Entry-bearing fields correctly (issue 73, ADR 0002): guessedText (the already-revealed guessed
// word) reaches every recipient, while the in-hand Entry overlay is attached only for the Describer.
// An empty guessedText (turnStarted / entryPenalized) is omitted.
func TestTurnEventPayloadGuessedTextPublic(t *testing.T) {
	t.Parallel()
	turn := registry.TurnWire{Phase: "inProgress", TeamID: "t1", DescriberID: "p1"}
	next := &registry.EntryWire{ID: "e2", Text: "secret-next"}

	guesser, isMap := turnEventPayload(turn, 3, map[string]int{"t1": 1}, 1, next, "revealed",
		registry.RecipientView{Perspective: registry.PerspectiveGuesser}).(map[string]any)
	if !isMap {
		t.Fatalf("guesser payload is not a map")
	}
	if guesser["guessedText"] != "revealed" {
		t.Fatalf("guesser guessedText = %v, want \"revealed\"", guesser["guessedText"])
	}
	if gt, _ := guesser["turn"].(registry.TurnWire); gt.Entry != nil {
		t.Fatalf("guesser payload leaked in-hand Entry: %+v", gt.Entry)
	}

	describer, isMap := turnEventPayload(turn, 3, map[string]int{"t1": 1}, 1, next, "revealed",
		registry.RecipientView{Perspective: registry.PerspectiveDescriber}).(map[string]any)
	if !isMap {
		t.Fatalf("describer payload is not a map")
	}
	if dt, _ := describer["turn"].(registry.TurnWire); dt.Entry == nil || dt.Entry.Text != "secret-next" {
		t.Fatalf("describer payload missing in-hand Entry")
	}

	empty, isMap := turnEventPayload(turn, 3, nil, 0, nil, "",
		registry.RecipientView{Perspective: registry.PerspectiveGuesser}).(map[string]any)
	if !isMap {
		t.Fatalf("empty payload is not a map")
	}
	if _, present := empty["guessedText"]; present {
		t.Fatalf("empty guessedText should be omitted from the payload")
	}
}
