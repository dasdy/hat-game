package registry

// Recipient scoping: what a given recipient may see. The connection-side half
// (mayExecuteHostCommand, mayExecuteAsPlayer) is tested with the transport.

import (
	"testing"

	"github.com/dasdy/hat-game/server/domain"
)

func TestScopeSnapshotPassthrough(t *testing.T) {
	t.Parallel()
	base := SnapshotPayload{ID: "g1", JoinCode: "ABCDE", Stage: domain.StageConfiguration.String()}
	game := &domain.Game{ID: "g1"}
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
		{"empty recipient", &GameScope{stage: domain.StagePlay, describerID: "d1"}, "", PerspectiveWatcher},
		{"submission author", &GameScope{stage: domain.StageSubmission}, "p1", PerspectiveAuthor},
		{"play describer", &GameScope{stage: domain.StagePlay, describerID: "d1"}, "d1", PerspectiveDescriber},
		{
			"teams active guesser",
			&GameScope{
				stage: domain.StagePlay, describerID: "d1", playFormat: domain.PlayFormatTeams,
				activeUnitID: "team-a", playerTeams: map[string]string{"g1": "team-a"},
			},
			"g1", PerspectiveGuesser,
		},
		{
			"teams watcher",
			&GameScope{
				stage: domain.StagePlay, describerID: "d1", playFormat: domain.PlayFormatTeams,
				activeUnitID: "team-a", playerTeams: map[string]string{"w1": "team-b"},
			},
			"w1", PerspectiveWatcher,
		},
		{
			"ffa guesser",
			&GameScope{stage: domain.StagePlay, describerID: "d1", playFormat: domain.PlayFormatFreeForAll},
			"g1", PerspectiveGuesser,
		},
		{"finished watcher", &GameScope{stage: domain.StageFinished}, "p1", PerspectiveWatcher},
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
	game := &domain.Game{
		Stage:            domain.StageSubmission,
		EntriesPerPlayer: 5,
		Submissions: map[string][]domain.EntryDraft{
			"author": {{ID: "e1", Text: "secret"}},
		},
	}
	base := SnapshotPayload{Stage: domain.StageSubmission.String()}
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
	turn := TurnWire{Phase: domain.PhaseInProgress.String(), DescriberID: "d1"}
	game := &domain.Game{
		Stage:        domain.StagePlay,
		Phase:        domain.PhaseInProgress,
		DescriberID:  "d1",
		CurrentEntry: &domain.HatEntry{ID: "e1", Text: "secret"},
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
	scope := &GameScope{stage: domain.StageSubmission}
	authorView := RecipientView{RecipientPlayerID: "author"}
	otherView := RecipientView{RecipientPlayerID: "other"}
	payload := EntryProgressWire{PlayerID: "author", Entry: &EntryWire{ID: "e1", Text: "secret"}}
	if result, ok := ScopeEventPayload(payload, scope, authorView).(EntryProgressWire); !ok || result.Entry == nil {
		t.Fatal("author should keep entry in event payload")
	}
	if result, ok := ScopeEventPayload(payload, scope, otherView).(EntryProgressWire); !ok || result.Entry != nil {
		t.Fatalf("non-author event should strip entry, got %+v", result)
	}
	unseated := RecipientView{}
	if result, ok := ScopeEventPayload(payload, scope, unseated).(EntryProgressWire); !ok || result.Entry != nil {
		t.Fatalf("unseated recipient should strip entry, got %+v", result)
	}
}

// One event is scoped once per recipient off the same value, so a strip for one must not be
// visible to the next. The value receivers on scopeFor are what guarantee it; this pins that.
func TestScopeEventPayloadDoubleScopeDoesNotMutateOriginal(t *testing.T) {
	t.Parallel()
	scope := &GameScope{stage: domain.StageSubmission}
	entry := EntryProgressWire{PlayerID: "author", Entry: &EntryWire{ID: "e1", Text: "secret"}}
	authorView := RecipientView{RecipientPlayerID: "author", Perspective: PerspectiveAuthor}
	otherView := RecipientView{RecipientPlayerID: "other", Perspective: PerspectiveWatcher}

	ScopeEventPayload(entry, scope, otherView)
	if entry.Entry == nil {
		t.Fatal("first scope mutated the shared payload")
	}
	ScopeEventPayload(entry, scope, authorView)
	if entry.Entry == nil {
		t.Fatal("second scope mutated the shared payload")
	}

	recapScope := &GameScope{stage: domain.StagePlay, describerID: "d1"}
	recap := TurnRecapWire{Log: []TurnLogEntryWire{{EntryID: "e1", Outcome: "guessed"}}}
	ScopeEventPayload(recap, recapScope, otherView)
	if recap.Log == nil {
		t.Fatal("scoping stripped log from the shared payload")
	}
}

// unauthorizedRecipients are recipients who must never receive a scoped secret: an active-team
// guesser, a seated watcher, and an unseated watcher (empty id, the else branch of the gate).
func TestScopeEventPayloadStripsLogForNonDescriber(t *testing.T) {
	t.Parallel()
	scope := &GameScope{stage: domain.StagePlay, describerID: "d1", playFormat: domain.PlayFormatFreeForAll}
	payload := TurnRecapWire{Log: []TurnLogEntryWire{{EntryID: "e1", Outcome: "guessed"}}}
	describerView := RecipientView{RecipientPlayerID: "d1", Perspective: PerspectiveDescriber}
	guesserView := RecipientView{RecipientPlayerID: "g1", Perspective: PerspectiveGuesser}
	unseated := RecipientView{}

	if result, ok := ScopeEventPayload(payload, scope, describerView).(TurnRecapWire); !ok || result.Log == nil {
		t.Fatal("describer should keep recap log in event payload")
	}
	if result, ok := ScopeEventPayload(payload, scope, guesserView).(TurnRecapWire); !ok || result.Log != nil {
		t.Fatalf("guesser event should strip log, got %+v", result)
	}
	if result, ok := ScopeEventPayload(payload, scope, unseated).(TurnRecapWire); !ok || result.Log != nil {
		t.Fatalf("unseated recipient should strip log, got %+v", result)
	}
}
