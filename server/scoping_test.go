package main

import "testing"

func TestRecipientPlayerID(t *testing.T) {
	t.Parallel()
	conn := &wsConn{playerID: "p1"}
	if got := conn.recipientPlayerID(); got != "p1" {
		t.Fatalf("recipientPlayerID() = %q, want p1", got)
	}
	conn.activePlayerID = "p2"
	if got := conn.recipientPlayerID(); got != "p2" {
		t.Fatalf("recipientPlayerID() with active = %q, want p2", got)
	}
}

func TestSeatedPlayers(t *testing.T) {
	t.Parallel()
	conn := &wsConn{}
	if got := conn.seatedPlayers(); got != nil {
		t.Fatalf("empty conn seatedPlayers = %v, want nil", got)
	}
	conn.seatPlayer("a")
	conn.seatPlayer("b")
	got := conn.seatedPlayers()
	if len(got) != 2 || got[0] != "a" || got[1] != "b" {
		t.Fatalf("seatedPlayers = %v, want [a b]", got)
	}
}

func TestMayExecuteHostCommand(t *testing.T) {
	t.Parallel()
	conn := &wsConn{}
	conn.seatPlayer("host")
	if !mayExecuteHostCommand(conn, "host") {
		t.Fatal("expected host seat on client to allow Host commands")
	}
	if mayExecuteHostCommand(conn, "other") {
		t.Fatal("expected non-host id to be rejected")
	}
	conn.activePlayerID = "guest"
	if !mayExecuteHostCommand(conn, "host") {
		t.Fatal("expected Host commands while guest is Active when Host is seated (ADR 0007)")
	}
	// Guard branch: a nil connection or an empty Host id is never authorized.
	if mayExecuteHostCommand(nil, "host") {
		t.Fatal("expected nil conn to be rejected")
	}
	if mayExecuteHostCommand(conn, "") {
		t.Fatal("expected empty hostID to be rejected")
	}
}

func TestMayExecuteAsPlayer(t *testing.T) {
	t.Parallel()
	conn := &wsConn{}
	conn.seatPlayer("alice")
	conn.seatPlayer("bob")
	conn.activePlayerID = "bob"
	if !mayExecuteAsPlayer(conn, "bob") {
		t.Fatal("expected Active Player to act as self")
	}
	if mayExecuteAsPlayer(conn, "alice") {
		t.Fatal("expected non-Active seated Player to be rejected")
	}
	// Guard branch: a nil connection or an empty Player id is never authorized.
	if mayExecuteAsPlayer(nil, "bob") {
		t.Fatal("expected nil conn to be rejected")
	}
	if mayExecuteAsPlayer(conn, "") {
		t.Fatal("expected empty playerID to be rejected")
	}
}

func TestScopeSnapshotPassthrough(t *testing.T) {
	t.Parallel()
	base := snapshotPayload{ID: "g1", JoinCode: "ABCDE", Stage: stageConfiguration}
	game := &Game{ID: "g1"}
	got := scopeSnapshot(base, game, "p1")
	if got.ID != base.ID || got.JoinCode != base.JoinCode || got.Stage != base.Stage {
		t.Fatalf("scopeSnapshot changed base: %+v vs %+v", got, base)
	}
}

func TestPerspectiveFor(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name        string
		scope       *gameScope
		recipientID string
		want        PlayerPerspective
	}{
		{"nil scope", nil, "p1", PerspectiveWatcher},
		{"empty recipient", &gameScope{stage: StagePlay, describerID: "d1"}, "", PerspectiveWatcher},
		{"submission author", &gameScope{stage: StageSubmission}, "p1", PerspectiveAuthor},
		{"play describer", &gameScope{stage: StagePlay, describerID: "d1"}, "d1", PerspectiveDescriber},
		{
			"teams active guesser",
			&gameScope{
				stage: StagePlay, describerID: "d1", playFormat: PlayFormatTeams,
				activeUnitID: "team-a", playerTeams: map[string]string{"g1": "team-a"},
			},
			"g1", PerspectiveGuesser,
		},
		{
			"teams watcher",
			&gameScope{
				stage: StagePlay, describerID: "d1", playFormat: PlayFormatTeams,
				activeUnitID: "team-a", playerTeams: map[string]string{"w1": "team-b"},
			},
			"w1", PerspectiveWatcher,
		},
		{
			"ffa guesser",
			&gameScope{stage: StagePlay, describerID: "d1", playFormat: PlayFormatFreeForAll},
			"g1", PerspectiveGuesser,
		},
		{"finished watcher", &gameScope{stage: StageFinished}, "p1", PerspectiveWatcher},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			if got := perspectiveFor(tc.scope, tc.recipientID); got != tc.want {
				t.Fatalf("perspectiveFor() = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestScopeSnapshotSubmissionMyEntries(t *testing.T) {
	t.Parallel()
	game := &Game{
		Stage:            StageSubmission,
		EntriesPerPlayer: 5,
		Submissions: map[string][]entryDraft{
			"author": {{ID: "e1", Text: "secret"}},
		},
	}
	base := snapshotPayload{Stage: stageSubmission}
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
	turn := turnWire{Phase: turnPhaseInProgress, DescriberID: "d1"}
	game := &Game{
		Stage:        StagePlay,
		Phase:        PhaseInProgress,
		DescriberID:  "d1",
		CurrentEntry: &hatEntry{ID: "e1", Text: "secret"},
	}
	base := snapshotPayload{Turn: &turn}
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
	scope := &gameScope{stage: StageSubmission}
	authorView := RecipientView{RecipientPlayerID: "author"}
	otherView := RecipientView{RecipientPlayerID: "other"}
	payload := map[string]any{
		"playerId": "author",
		"entry":    entryWire{ID: "e1", Text: "secret"},
	}
	if result, ok := scopeEventPayload(payload, scope, authorView).(map[string]any); !ok || result["entry"] == nil {
		t.Fatal("author should keep entry in event payload")
	}
	otherPayload := map[string]any{
		"playerId": "author",
		"entry":    entryWire{ID: "e1", Text: "secret"},
	}
	if result, ok := scopeEventPayload(otherPayload, scope, otherView).(map[string]any); !ok || result["entry"] != nil {
		t.Fatalf("non-author event should strip entry, got %+v", result)
	}
}

func TestScopeEventPayloadDoubleScopeDoesNotMutateOriginal(t *testing.T) {
	t.Parallel()
	scope := &gameScope{stage: StageSubmission}
	payload := map[string]any{
		"playerId": "author",
		"entry":    entryWire{ID: "e1", Text: "secret"},
		"log":      []turnLogEntry{{EntryID: "e1", Outcome: "guessed"}},
	}
	authorView := RecipientView{RecipientPlayerID: "author", Perspective: PerspectiveAuthor}
	otherView := RecipientView{RecipientPlayerID: "other", Perspective: PerspectiveWatcher}

	scopeEventPayload(payload, scope, otherView)
	if payload["entry"] == nil {
		t.Fatal("first scope mutated the shared payload map")
	}

	scopeEventPayload(payload, scope, authorView)
	if payload["entry"] == nil {
		t.Fatal("second scope mutated the shared payload map")
	}
	if payload["log"] == nil {
		t.Fatal("second scope stripped log from the shared payload map")
	}
}

// unauthorizedRecipients are recipients who must never receive a scoped secret: an active-team
// guesser, a seated watcher, and an unseated watcher (empty id, the else branch of the gate).
var unauthorizedRecipients = []RecipientView{
	{RecipientPlayerID: "g1", Perspective: PerspectiveGuesser},
	{RecipientPlayerID: "w1", Perspective: PerspectiveWatcher},
	{RecipientPlayerID: "", Perspective: PerspectiveWatcher},
}

// assertNoSecretLeak runs a scoped event payload through scopeEventPayload for every
// unauthorized recipient and fails if any receives entry or log.
func assertNoSecretLeak(t *testing.T, event string, scope *gameScope, build func() map[string]any) {
	t.Helper()
	for _, view := range unauthorizedRecipients {
		scoped, ok := scopeEventPayload(build(), scope, view).(map[string]any)
		if !ok {
			t.Fatalf("%s: scopeEventPayload returned non-map for %+v", event, view)
		}
		if scoped["entry"] != nil || scoped["log"] != nil {
			t.Fatalf("%s: recipient %+v leaked a secret: %+v", event, view, scoped)
		}
	}
}

// TestScopeEventPayloadIsSingleGateForScopedEvents exercises scopeEventPayload as the single
// authoritative per-recipient filter (issue 60): every scoped event that carries a top-level
// secret is fed through the gate with the secret included, and no non-author / non-Describer
// recipient may ever receive `entry` (Entry text) or `log` (ADR 0002/0012, 0010). The authorized
// recipient keeps the secret, so the wire contract per perspective is unchanged. (The nested
// turn.Entry overlay on turnStarted/entryGuessed is scoped at construction in turnEventPayload,
// covered by the ws_play tests, not by this top-level gate.)
func TestScopeEventPayloadIsSingleGateForScopedEvents(t *testing.T) {
	t.Parallel()
	const describer = "d1"
	submissionScope := &gameScope{stage: StageSubmission}
	playScope := &gameScope{stage: StagePlay, describerID: describer, playFormat: PlayFormatFreeForAll}

	entryEvent := func() map[string]any {
		return map[string]any{"playerId": "author", "entry": entryWire{ID: "e1", Text: "secret"}}
	}
	logEvent := func() map[string]any {
		return map[string]any{"log": []turnLogEntry{{EntryID: "e1", Outcome: "guessed"}}}
	}

	cases := []struct {
		event      string
		scope      *gameScope
		build      func() map[string]any
		secret     string        // the key the authorized recipient keeps
		authorized RecipientView // the sole recipient allowed to receive the secret
	}{
		{eventEntrySubmitted, submissionScope, entryEvent, "entry",
			RecipientView{RecipientPlayerID: "author", Perspective: PerspectiveAuthor}},
		{eventTurnRecap, playScope, logEvent, "log",
			RecipientView{RecipientPlayerID: describer, Perspective: PerspectiveDescriber}},
		{eventTurnRecapRevised, playScope, logEvent, "log",
			RecipientView{RecipientPlayerID: describer, Perspective: PerspectiveDescriber}},
	}
	for _, testCase := range cases {
		t.Run(testCase.event, func(t *testing.T) {
			t.Parallel()
			// The intended recipient keeps the secret: no over-stripping, wire contract intact.
			kept, ok := scopeEventPayload(testCase.build(), testCase.scope, testCase.authorized).(map[string]any)
			if !ok || kept[testCase.secret] == nil {
				t.Fatalf("%s: authorized recipient lost %q: %+v", testCase.event, testCase.secret, kept)
			}
			assertNoSecretLeak(t, testCase.event, testCase.scope, testCase.build)
		})
	}
}

func TestScopeEventPayloadStripsLogForNonDescriber(t *testing.T) {
	t.Parallel()
	scope := &gameScope{stage: StagePlay, describerID: "d1", playFormat: PlayFormatFreeForAll}
	payload := map[string]any{
		"log": []turnLogEntry{{EntryID: "e1", Outcome: "guessed"}},
	}
	describerView := RecipientView{RecipientPlayerID: "d1", Perspective: PerspectiveDescriber}
	guesserView := RecipientView{RecipientPlayerID: "g1", Perspective: PerspectiveGuesser}

	if result, ok := scopeEventPayload(payload, scope, describerView).(map[string]any); !ok || result["log"] == nil {
		t.Fatal("describer should keep recap log in event payload")
	}
	if result, ok := scopeEventPayload(payload, scope, guesserView).(map[string]any); !ok || result["log"] != nil {
		t.Fatalf("guesser event should strip log, got %+v", result)
	}
}
