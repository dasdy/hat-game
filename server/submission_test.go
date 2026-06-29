package main

import (
	"strings"
	"testing"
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

	result, err := reg.StartPlay(game.ID)
	if err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	if result.Stage != stagePlay || result.HatSize != 2 {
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

func TestSubmitEntryRejectsOverLimit(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)

	for range defaultEntriesPerPlayer {
		if _, err := reg.SubmitEntry(game.ID, players[0].Player.ID, "word"); err != nil {
			t.Fatalf("SubmitEntry: %v", err)
		}
	}
	_, err := reg.SubmitEntry(game.ID, players[0].Player.ID, "one more")
	assertCommandError(t, err, "ENTRY_LIMIT")
}

func TestSubmitEntryRejectsInvalidText(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)
	author := players[0].Player.ID

	for _, text := range []string{"", "   ", strings.Repeat("x", maxEntryLen+1)} {
		_, err := reg.SubmitEntry(game.ID, author, text)
		assertCommandError(t, err, "ENTRY_INVALID")
	}
	if len(reg.Get(game.ID).Submissions[author]) != 0 {
		t.Fatal("rejected SubmitEntry stored an Entry")
	}
}

func TestSubmitEntryRejectsUnknownPlayer(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)

	_, err := reg.SubmitEntry(game.ID, "no-such-player", "Marie Curie")
	assertCommandError(t, err, "PLAYER_NOT_FOUND")
}

func TestStartPlayRejectsWrongStage(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	// A freshly created Game is still in Configuration, so StartPlay (a Submission-stage command)
	// is out of stage.
	game := mustCreate(t, reg)

	_, err := reg.StartPlay(game.ID)
	assertCommandError(t, err, "WRONG_STAGE")

	if reg.Get(game.ID).Stage != StageConfiguration {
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
	result, err := reg.StartPlay(game.ID)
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

	snap, ok := reg.ScopedSnapshot(game.ID, players[0].Player.ID)
	if !ok {
		t.Fatal("ScopedSnapshot returned false")
	}
	if snap.EntriesPerPlayer != defaultEntriesPerPlayer {
		t.Fatalf("entriesPerPlayer = %d, want %d", snap.EntriesPerPlayer, defaultEntriesPerPlayer)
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
	if stored.Phase == PhaseInProgress {
		t.Fatalf("opening Turn should await Start, not be active")
	}
	if stored.activeTeamID() != teamA {
		t.Fatalf("active team = %q, want first team %q", stored.activeTeamID(), teamA)
	}
	// The first Team's first member describes its opening Turn.
	if stored.DescriberID != players[0].Player.ID {
		t.Fatalf("describer = %q, want first member %q", stored.DescriberID, players[0].Player.ID)
	}
	if stored.CurrentEntry != nil {
		t.Fatalf("Entry must stay hidden until Start, got %+v", stored.CurrentEntry)
	}
}
