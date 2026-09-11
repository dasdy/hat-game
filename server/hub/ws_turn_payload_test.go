package hub

// turnEventPayload builds the turnStarted/turnContinued payload at the transport boundary,
// so its scoping test lives with it rather than with the registry.

import (
	"encoding/json"
	"strings"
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

	guesser := registry.TurnEventPayload(turn, 3, map[string]int{"t1": 1}, 1, next, "revealed", 0,
		registry.RecipientView{Perspective: registry.PerspectiveGuesser})
	if guesser.GuessedText != "revealed" {
		t.Fatalf("guesser guessedText = %q, want \"revealed\"", guesser.GuessedText)
	}
	if guesser.Turn.Entry != nil {
		t.Fatalf("guesser payload leaked in-hand Entry: %+v", guesser.Turn.Entry)
	}

	describer := registry.TurnEventPayload(turn, 3, map[string]int{"t1": 1}, 1, next, "revealed", 0,
		registry.RecipientView{Perspective: registry.PerspectiveDescriber})
	if describer.Turn.Entry == nil || describer.Turn.Entry.Text != "secret-next" {
		t.Fatalf("describer payload missing in-hand Entry")
	}

	// guessedText and scores are omitempty, so turnStarted still sends neither key.
	empty := registry.TurnEventPayload(turn, 3, nil, 0, nil, "", 0,
		registry.RecipientView{Perspective: registry.PerspectiveGuesser})
	if empty.GuessedText != "" {
		t.Fatalf("empty guessedText should stay empty, got %q", empty.GuessedText)
	}
	raw, err := json.Marshal(empty)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	for _, key := range []string{"guessedText", "scores"} {
		if strings.Contains(string(raw), key) {
			t.Fatalf("turnStarted payload should omit %q, got %s", key, raw)
		}
	}
}
