package registry

import (
	"slices"
	"strings"
	"testing"

	"github.com/dasdy/hat-game/server/domain"
)

func TestStartPlaySealsHatAnonymized(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)

	_, err := reg.SubmitEntry(game.ID, players[0].Player.ID, "Marie Curie")
	if err != nil {
		t.Fatalf("SubmitEntry: %v", err)
	}
	_, err = reg.SubmitEntry(game.ID, players[1].Player.ID, "Rubber duck")
	if err != nil {
		t.Fatalf("SubmitEntry: %v", err)
	}

	result, err := reg.StartPlay(game.ID, asHost(t, reg, game.ID))
	if err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	if result.Stage != domain.StagePlay.String() || result.HatSize != 2 {
		t.Fatalf("StartPlay = (%q, %d), want (play, 2)", result.Stage, result.HatSize)
	}
	stored := reg.Get(game.ID)
	if len(stored.Hat) != 2 {
		t.Fatalf("hat len = %d, want 2", len(stored.Hat))
	}
	for _, entry := range stored.Hat {
		if entry.ID == "" || entry.Text == "" {
			t.Fatalf("hat entry missing id/text: %+v", entry)
		}
	}
}

//nolint:funlen,paralleltest,tparallel // one sealed Hat, sequential reject rows
func TestSubmitEntryRejections(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()

	limitGame := mustCreate(t, reg)
	limitPlayers := joinPlayers(t, reg, limitGame.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, limitGame.ID, limitGame.Teams[0].ID, limitGame.Teams[1].ID, limitPlayers)
	lockRosterOK(t, reg, limitGame.ID)
	limitAuthor := limitPlayers[0].Player.ID
	for range domain.DefaultEntriesPerPlayer {
		if _, err := reg.SubmitEntry(limitGame.ID, limitAuthor, "word"); err != nil {
			t.Fatalf("SubmitEntry: %v", err)
		}
	}

	submitGameID, submitPlayers := lockedSubmission(t, reg)
	submitAuthor := submitPlayers[0].Player.ID

	editGameID, editPlayers := lockedSubmission(t, reg)
	editAuthor := editPlayers[0].Player.ID
	keep := submitEntryOK(t, reg, editGameID, editAuthor, "keep me")

	assertSubmitEmpty := func(t *testing.T) {
		t.Helper()
		if len(reg.Get(submitGameID).Submissions[submitAuthor]) != 0 {
			t.Fatal("rejected SubmitEntry stored an Entry")
		}
	}
	assertEditUnchanged := func(t *testing.T) {
		t.Helper()
		if reg.Get(editGameID).Submissions[editAuthor][0].Text != "keep me" {
			t.Fatal("rejected EditEntry mutated the Entry")
		}
	}

	cases := []struct {
		name     string
		call     func() error
		wantCode string
		after    func(t *testing.T)
	}{
		{
			name: "submit over limit",
			call: func() error {
				_, err := reg.SubmitEntry(limitGame.ID, limitAuthor, "one more")
				return err
			},
			wantCode: "ENTRY_LIMIT",
		},
		{
			name: "submit blank",
			call: func() error {
				_, err := reg.SubmitEntry(submitGameID, submitAuthor, "")
				return err
			},
			wantCode: "ENTRY_INVALID",
			after:    assertSubmitEmpty,
		},
		{
			name: "submit whitespace",
			call: func() error {
				_, err := reg.SubmitEntry(submitGameID, submitAuthor, "   ")
				return err
			},
			wantCode: "ENTRY_INVALID",
			after:    assertSubmitEmpty,
		},
		{
			name: "submit too long",
			call: func() error {
				_, err := reg.SubmitEntry(submitGameID, submitAuthor, strings.Repeat("x", domain.MaxEntryLen+1))
				return err
			},
			wantCode: "ENTRY_INVALID",
			after:    assertSubmitEmpty,
		},
		{
			name: "submit unknown player",
			call: func() error {
				_, err := reg.SubmitEntry(submitGameID, "no-such-player", "Marie Curie")
				return err
			},
			wantCode: "PLAYER_NOT_FOUND",
		},
		{
			name: "edit blank",
			call: func() error {
				_, err := reg.EditEntry(editGameID, editAuthor, keep.EntryID, "")
				return err
			},
			wantCode: "ENTRY_INVALID",
			after:    assertEditUnchanged,
		},
		{
			name: "edit whitespace",
			call: func() error {
				_, err := reg.EditEntry(editGameID, editAuthor, keep.EntryID, "   ")
				return err
			},
			wantCode: "ENTRY_INVALID",
			after:    assertEditUnchanged,
		},
		{
			name: "edit too long",
			call: func() error {
				_, err := reg.EditEntry(editGameID, editAuthor, keep.EntryID, strings.Repeat("x", domain.MaxEntryLen+1))
				return err
			},
			wantCode: "ENTRY_INVALID",
			after:    assertEditUnchanged,
		},
		{
			name: "edit unknown id",
			call: func() error {
				_, err := reg.EditEntry(editGameID, editAuthor, "no-such-entry", "text")
				return err
			},
			wantCode: "ENTRY_NOT_FOUND",
		},
		{
			name: "remove unknown id",
			call: func() error {
				_, err := reg.RemoveEntry(editGameID, editAuthor, "no-such-entry")
				return err
			},
			wantCode: "ENTRY_NOT_FOUND",
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			assertCommandError(t, testCase.call(), testCase.wantCode)
			if testCase.after != nil {
				testCase.after(t)
			}
		})
	}
}

func TestEditEntryUpdatesTextInPlace(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players := lockedSubmission(t, reg)
	author := players[0].Player.ID

	first := submitEntryOK(t, reg, gameID, author, "typo")
	second := submitEntryOK(t, reg, gameID, author, "keep")

	edited, err := reg.EditEntry(gameID, author, first.EntryID, "fixed")
	if err != nil {
		t.Fatalf("EditEntry: %v", err)
	}
	assertEditResult(t, edited, editEntryResult{EntryID: first.EntryID, Text: "fixed", Count: 2})

	stored := reg.Get(gameID).Submissions[author]
	// Edit keeps list length, position, and the stable id.
	assertDrafts(t, stored, []domain.EntryDraft{
		{ID: first.EntryID, Text: "fixed"},
		{ID: second.EntryID, Text: "keep"},
	})
}

func assertEditResult(t *testing.T, got, want editEntryResult) {
	t.Helper()
	if got.EntryID != want.EntryID || got.Text != want.Text || got.Count != want.Count {
		t.Fatalf("EditEntry result = %+v, want %+v", got, want)
	}
}

func assertDrafts(t *testing.T, got, want []domain.EntryDraft) {
	t.Helper()
	if len(got) != len(want) {
		t.Fatalf("drafts len = %d, want %d", len(got), len(want))
	}
	for i, draft := range want {
		if got[i] != draft {
			t.Fatalf("draft[%d] = %+v, want %+v", i, got[i], draft)
		}
	}
}

func TestRemoveEntryDropsEntryAndReopensDone(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players := lockedSubmission(t, reg)
	author := players[0].Player.ID

	var last SubmitEntryResult
	for range domain.DefaultEntriesPerPlayer {
		last = submitEntryOK(t, reg, gameID, author, "word")
	}
	if !last.Done {
		t.Fatalf("expected author done after submitting the quota")
	}

	removed, err := reg.RemoveEntry(gameID, author, last.EntryID)
	if err != nil {
		t.Fatalf("RemoveEntry: %v", err)
	}
	if removed.Count != domain.DefaultEntriesPerPlayer-1 || removed.Done {
		t.Fatalf("RemoveEntry result = %+v, want count dropped and done reopened", removed)
	}
	stored := reg.Get(gameID).Submissions[author]
	if len(stored) != domain.DefaultEntriesPerPlayer-1 {
		t.Fatalf("submissions len = %d, want %d", len(stored), domain.DefaultEntriesPerPlayer-1)
	}
	if slices.ContainsFunc(stored, func(d domain.EntryDraft) bool { return d.ID == last.EntryID }) {
		t.Fatal("removed Entry still present")
	}
}

func TestEditAndRemoveRejectedAfterSeal(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players := lockedSubmission(t, reg)
	author := players[0].Player.ID

	entry := submitEntryOK(t, reg, gameID, author, "before seal")
	if _, err := reg.StartPlay(gameID, asHost(t, reg, gameID)); err != nil {
		t.Fatalf("StartPlay: %v", err)
	}

	_, editErr := reg.EditEntry(gameID, author, entry.EntryID, "too late")
	assertCommandError(t, editErr, "WRONG_STAGE")
	_, removeErr := reg.RemoveEntry(gameID, author, entry.EntryID)
	assertCommandError(t, removeErr, "WRONG_STAGE")
}

func TestStartPlayRejectsWrongStage(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	// A freshly created Game is still in Configuration, so StartPlay (a Submission-stage command)
	// is out of stage.
	game := mustCreate(t, reg)
	_ = joinPlayers(t, reg, game.ID, "Host")

	_, err := reg.StartPlay(game.ID, asHost(t, reg, game.ID))
	assertCommandError(t, err, "WRONG_STAGE")

	if reg.Get(game.ID).Stage != domain.StageConfiguration {
		t.Fatal("rejected StartPlay advanced the stage")
	}
}

func TestStartPlayPartialSeal(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)

	_, err := reg.SubmitEntry(game.ID, players[2].Player.ID, "only one")
	if err != nil {
		t.Fatalf("SubmitEntry: %v", err)
	}
	result, err := reg.StartPlay(game.ID, asHost(t, reg, game.ID))
	if err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	if result.HatSize != 1 {
		t.Fatalf("hat size = %d, want 1 (partial seal)", result.HatSize)
	}
}

func TestScopedSnapshotSubmissionFields(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)

	if _, err := reg.SubmitEntry(game.ID, players[0].Player.ID, "first"); err != nil {
		t.Fatalf("SubmitEntry: %v", err)
	}

	snap, _, ok := reg.ScopedSnapshot(game.ID, players[0].Player.ID)
	if !ok {
		t.Fatal("ScopedSnapshot returned false")
	}
	if snap.EntriesPerPlayer != domain.DefaultEntriesPerPlayer {
		t.Fatalf("entriesPerPlayer = %d, want %d", snap.EntriesPerPlayer, domain.DefaultEntriesPerPlayer)
	}
	if snap.SubmissionProgress == nil || snap.SubmissionProgress.DoneCount != 0 {
		t.Fatalf("submissionProgress = %+v, want roster-wide progress", snap.SubmissionProgress)
	}
	if len(snap.MyEntries) != 1 || snap.MyEntries[0].Text != "first" {
		t.Fatalf("myEntries = %+v, want author's first entry", snap.MyEntries)
	}
}

func TestStartPlaySetsUpRoundOneTurn(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie")

	stored := reg.Get(gameID)
	if stored.Round != 1 {
		t.Fatalf("round = %d, want 1", stored.Round)
	}
	if stored.Phase == domain.PhaseInProgress {
		t.Fatalf("opening Turn should await Start, not be active")
	}
	if stored.ActiveTeamID() != teamA {
		t.Fatalf("active team = %q, want first team %q", stored.ActiveTeamID(), teamA)
	}
	// The first Team's first member describes its opening Turn.
	if stored.DescriberID != players[0].Player.ID {
		t.Fatalf("describer = %q, want first member %q", stored.DescriberID, players[0].Player.ID)
	}
	if stored.CurrentEntry != nil {
		t.Fatalf("Entry must stay hidden until Start, got %+v", stored.CurrentEntry)
	}
}
