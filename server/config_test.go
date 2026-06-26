package main

import (
	"errors"
	"testing"
	"time"
)

func TestCreateHasDefaultTeams(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()
	if len(game.Teams) != 2 {
		t.Fatalf("teams len = %d, want 2", len(game.Teams))
	}
	if game.Teams[0].Name == "" || game.Teams[1].Name == "" {
		t.Fatalf("default teams missing names: %+v", game.Teams)
	}
}

func TestCreateAppliesDefaultTimings(t *testing.T) {
	t.Parallel()
	game := NewRegistry().Create()
	if game.TurnDuration != defaultTurnDuration {
		t.Fatalf("TurnDuration = %v, want %v", game.TurnDuration, defaultTurnDuration)
	}
	if game.IntermissionDuration != defaultIntermissionDuration {
		t.Fatalf("IntermissionDuration = %v, want %v", game.IntermissionDuration, defaultIntermissionDuration)
	}
}

func TestCreateHonorsCustomTimings(t *testing.T) {
	t.Parallel()
	game := NewRegistry().Create(GameParams{
		TurnDuration:         3 * time.Second,
		IntermissionDuration: 2 * time.Second,
	})
	if game.TurnDuration != 3*time.Second {
		t.Fatalf("TurnDuration = %v, want 3s", game.TurnDuration)
	}
	if game.IntermissionDuration != 2*time.Second {
		t.Fatalf("IntermissionDuration = %v, want 2s", game.IntermissionDuration)
	}
}

func TestGameParamsRejectsOutOfBounds(t *testing.T) {
	t.Parallel()
	_, err := normalizeGameParams(GameParams{TurnDuration: 500 * time.Millisecond})
	var cmdErr commandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != settingsBoundsCode {
		t.Fatalf("normalize short turn = %v, want %s", err, settingsBoundsCode)
	}
	_, err = normalizeGameParams(GameParams{IntermissionDuration: 45 * time.Second})
	if !errors.As(err, &cmdErr) || cmdErr.Code != settingsBoundsCode {
		t.Fatalf("normalize long intermission = %v, want %s", err, settingsBoundsCode)
	}
}

func TestPickTeamUpdatesPlayer(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()
	players := joinPlayers(t, reg, game.ID, "Mara")
	teamID := game.Teams[0].ID
	if err := reg.PickTeam(game.ID, players[0].Player.ID, teamID); err != nil {
		t.Fatalf("PickTeam: %v", err)
	}
	if got := reg.Get(game.ID).playerByID(players[0].Player.ID).TeamID; got != teamID {
		t.Fatalf("TeamID = %q, want %q", got, teamID)
	}
}

func TestLockRosterRejectedWhenNotReady(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()
	joinPlayers(t, reg, game.ID, "Mara", "Theo")

	_, _, err := reg.LockRoster(game.ID)
	var cmdErr commandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != "ROSTER_NOT_READY" {
		t.Fatalf("LockRoster error = %v, want ROSTER_NOT_READY", err)
	}
}

func TestLockRosterAdvancesToSubmission(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)

	stage, entriesPerPlayer, err := reg.LockRoster(game.ID)
	if err != nil {
		t.Fatalf("LockRoster: %v", err)
	}
	if stage != "submission" {
		t.Fatalf("stage = %q, want submission", stage)
	}
	if entriesPerPlayer != defaultEntriesPerPlayer {
		t.Fatalf("entriesPerPlayer = %d, want %d", entriesPerPlayer, defaultEntriesPerPlayer)
	}
	if reg.Get(game.ID).Stage != StageSubmission {
		t.Fatalf("stored stage = %v, want submission", reg.Get(game.ID).Stage)
	}
}

func TestAddRemoveTeamBounds(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()

	for range maxTeams - 2 {
		if _, err := reg.AddTeam(game.ID, ""); err != nil {
			t.Fatalf("AddTeam: %v", err)
		}
	}
	if _, err := reg.AddTeam(game.ID, ""); err == nil {
		t.Fatal("AddTeam past max should fail")
	}

	stored := reg.Get(game.ID)
	for len(stored.Teams) > minTeams {
		last := stored.Teams[len(stored.Teams)-1].ID
		if err := reg.RemoveTeam(game.ID, last); err != nil {
			t.Fatalf("RemoveTeam empty team: %v", err)
		}
		stored = reg.Get(game.ID)
	}
	if err := reg.RemoveTeam(game.ID, stored.Teams[0].ID); err == nil {
		t.Fatal("RemoveTeam below min should fail")
	}
}

func TestRemoveNonemptyTeamRejected(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()
	players := joinPlayers(t, reg, game.ID, "Mara")
	_ = reg.PickTeam(game.ID, players[0].Player.ID, game.Teams[0].ID)
	if err := reg.RemoveTeam(game.ID, game.Teams[0].ID); err == nil {
		t.Fatal("RemoveTeam on nonempty team should fail")
	}
}

func TestRenameTeam(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()
	name, err := reg.RenameTeam(game.ID, game.Teams[0].ID, "  "+renamedTeamName+"  ")
	if err != nil {
		t.Fatalf("RenameTeam: %v", err)
	}
	if name != renamedTeamName {
		t.Fatalf("returned name = %q, want %s", name, renamedTeamName)
	}
	if reg.Get(game.ID).Teams[0].Name != renamedTeamName {
		t.Fatalf("stored name = %q, want %s", reg.Get(game.ID).Teams[0].Name, renamedTeamName)
	}
}

func TestAddTeamDefaultNameAvoidsCollision(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create() // defaults: "Team 1", "Team 2"

	// Grow to three so a removal is allowed, drop "Team 1", then auto-add: the freed name is
	// reused rather than producing a second "Team 3" (which a naive len()+1 default would).
	if _, err := reg.AddTeam(game.ID, ""); err != nil {
		t.Fatalf("AddTeam grow: %v", err)
	}
	if err := reg.RemoveTeam(game.ID, game.Teams[0].ID); err != nil {
		t.Fatalf("RemoveTeam: %v", err)
	}
	added, err := reg.AddTeam(game.ID, "")
	if err != nil {
		t.Fatalf("AddTeam: %v", err)
	}
	if added.Name != "Team 1" {
		t.Fatalf("default name = %q, want Team 1", added.Name)
	}
	names := map[string]int{}
	for _, team := range reg.Get(game.ID).Teams {
		names[team.Name]++
	}
	for name, count := range names {
		if count > 1 {
			t.Fatalf("duplicate default team name %q (x%d)", name, count)
		}
	}
}
