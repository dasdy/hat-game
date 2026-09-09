package registry

// Recipient scoping: what a given recipient may see. The connection-side half
// (mayExecuteHostCommand, mayExecuteAsPlayer) is tested with the transport.

import (
	"testing"
)

func TestScopeSnapshotPassthrough(t *testing.T) {
	t.Parallel()
	base := SnapshotPayload{ID: "g1", JoinCode: "ABCDE", Stage: stageConfiguration}
	game := &Game{ID: "g1"}
	got := scopeSnapshot(base, game, "p1")
	if got.ID != base.ID || got.JoinCode != base.JoinCode || got.Stage != base.Stage {
		t.Fatalf("ScopeSnapshot changed base: %+v vs %+v", got, base)
	}
}

func TestPerspectiveFor(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name        string
		scope       *GameScope
		recipientID string
		want        PlayerPerspective
	}{
		{"nil scope", nil, "p1", PerspectiveWatcher},
		{"empty recipient", &GameScope{stage: StagePlay, describerID: "d1"}, "", PerspectiveWatcher},
		{"submission author", &GameScope{stage: StageSubmission}, "p1", PerspectiveAuthor},
		{"play describer", &GameScope{stage: StagePlay, describerID: "d1"}, "d1", PerspectiveDescriber},
		{
			"teams active guesser",
			&GameScope{
				stage: StagePlay, describerID: "d1", playFormat: PlayFormatTeams,
				activeUnitID: "team-a", playerTeams: map[string]string{"g1": "team-a"},
			},
			"g1", PerspectiveGuesser,
		},
		{
			"teams watcher",
			&GameScope{
				stage: StagePlay, describerID: "d1", playFormat: PlayFormatTeams,
				activeUnitID: "team-a", playerTeams: map[string]string{"w1": "team-b"},
			},
			"w1", PerspectiveWatcher,
		},
		{
			"ffa guesser",
			&GameScope{stage: StagePlay, describerID: "d1", playFormat: PlayFormatFreeForAll},
			"g1", PerspectiveGuesser,
		},
		{"finished watcher", &GameScope{stage: StageFinished}, "p1", PerspectiveWatcher},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			if got := PerspectiveFor(tc.scope, tc.recipientID); got != tc.want {
				t.Fatalf("PerspectiveFor() = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestScopeSnapshotSubmissionMyEntries(t *testing.T) {
	t.Parallel()
	game := &Game{
		Stage:            StageSubmission,
		EntriesPerPlayer: 5,
		Submissions: map[string][]EntryDraft{
			"author": {{ID: "e1", Text: "secret"}},
		},
	}
	base := SnapshotPayload{Stage: stageSubmission}
	got := scopeSnapshot(base, game, "author")
	if len(got.MyEntries) != 1 || got.MyEntries[0].Text != "secret" {
		t.Fatalf("MyEntries = %+v, want author's draft", got.MyEntries)
	}
	other := scopeSnapshot(base, game, "other")
	if len(other.MyEntries) != 0 {
		t.Fatalf("other recipient MyEntries = %+v, want empty", other.MyEntries)
	}
}

func TestScopeSnapshotPlayEntryForDescriberOnly(t *testing.T) {
	t.Parallel()
	turn := TurnWire{Phase: turnPhaseInProgress, DescriberID: "d1"}
	game := &Game{
		Stage:        StagePlay,
		Phase:        PhaseInProgress,
		DescriberID:  "d1",
		CurrentEntry: &HatEntry{ID: "e1", Text: "secret"},
	}
	base := SnapshotPayload{Turn: &turn}
	got := scopeSnapshot(base, game, "d1")
	if got.Turn == nil || got.Turn.Entry == nil || got.Turn.Entry.Text != "secret" {
		t.Fatalf("describer snapshot = %+v, want Entry overlay", got.Turn)
	}
	guesser := scopeSnapshot(base, game, "g1")
	if guesser.Turn != nil && guesser.Turn.Entry != nil {
		t.Fatalf("guesser snapshot leaked Entry: %+v", guesser.Turn)
	}
}

func TestScopeEventPayloadStripsEntryForNonAuthor(t *testing.T) {
	t.Parallel()
	scope := &GameScope{stage: StageSubmission}
	authorView := RecipientView{RecipientPlayerID: "author"}
	otherView := RecipientView{RecipientPlayerID: "other"}
	payload := map[string]any{
		"playerId": "author",
		"entry":    EntryWire{ID: "e1", Text: "secret"},
	}
	if result, ok := ScopeEventPayload(payload, scope, authorView).(map[string]any); !ok || result["entry"] == nil {
		t.Fatal("author should keep entry in event payload")
	}
	otherPayload := map[string]any{
		"playerId": "author",
		"entry":    EntryWire{ID: "e1", Text: "secret"},
	}
	if result, ok := ScopeEventPayload(otherPayload, scope, otherView).(map[string]any); !ok || result["entry"] != nil {
		t.Fatalf("non-author event should strip entry, got %+v", result)
	}
}

func TestScopeEventPayloadDoubleScopeDoesNotMutateOriginal(t *testing.T) {
	t.Parallel()
	scope := &GameScope{stage: StageSubmission}
	payload := map[string]any{
		"playerId": "author",
		"entry":    EntryWire{ID: "e1", Text: "secret"},
		"log":      []TurnLogEntry{{EntryID: "e1", Outcome: "guessed"}},
	}
	authorView := RecipientView{RecipientPlayerID: "author", Perspective: PerspectiveAuthor}
	otherView := RecipientView{RecipientPlayerID: "other", Perspective: PerspectiveWatcher}

	ScopeEventPayload(payload, scope, otherView)
	if payload["entry"] == nil {
		t.Fatal("first scope mutated the shared payload map")
	}

	ScopeEventPayload(payload, scope, authorView)
	if payload["entry"] == nil {
		t.Fatal("second scope mutated the shared payload map")
	}
	if payload["log"] == nil {
		t.Fatal("second scope stripped log from the shared payload map")
	}
}

// unauthorizedRecipients are recipients who must never receive a scoped secret: an active-team
// guesser, a seated watcher, and an unseated watcher (empty id, the else branch of the gate).
func TestScopeEventPayloadStripsLogForNonDescriber(t *testing.T) {
	t.Parallel()
	scope := &GameScope{stage: StagePlay, describerID: "d1", playFormat: PlayFormatFreeForAll}
	payload := map[string]any{
		"log": []TurnLogEntry{{EntryID: "e1", Outcome: "guessed"}},
	}
	describerView := RecipientView{RecipientPlayerID: "d1", Perspective: PerspectiveDescriber}
	guesserView := RecipientView{RecipientPlayerID: "g1", Perspective: PerspectiveGuesser}

	if result, ok := ScopeEventPayload(payload, scope, describerView).(map[string]any); !ok || result["log"] == nil {
		t.Fatal("describer should keep recap log in event payload")
	}
	if result, ok := ScopeEventPayload(payload, scope, guesserView).(map[string]any); !ok || result["log"] != nil {
		t.Fatalf("guesser event should strip log, got %+v", result)
	}
}
