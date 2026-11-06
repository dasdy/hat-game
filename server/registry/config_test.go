package registry

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

const wrongStageCode = "WRONG_STAGE"

func TestCreateAppliesDefaults(t *testing.T) {
	t.Parallel()
	game := mustCreate(t, NewRegistry())
	if len(game.Teams) != 2 {
		t.Fatalf("teams len = %d, want 2", len(game.Teams))
	}
	if game.Teams[0].Name == "" || game.Teams[1].Name == "" {
		t.Fatalf("default teams missing names: %+v", game.Teams)
	}
	if game.TurnDurations != domain.DefaultTurnDurations() {
		t.Fatalf("TurnDurations = %v, want %v", game.TurnDurations, domain.DefaultTurnDurations())
	}
	if game.IntermissionDuration != domain.DefaultIntermissionDuration {
		t.Fatalf("IntermissionDuration = %v, want %v", game.IntermissionDuration, domain.DefaultIntermissionDuration)
	}
	if game.EntriesPerPlayer != domain.DefaultEntriesPerPlayer {
		t.Fatalf("EntriesPerPlayer = %d, want %d", game.EntriesPerPlayer, domain.DefaultEntriesPerPlayer)
	}
	if game.PlayFormat != domain.PlayFormatTeams {
		t.Fatalf("PlayFormat = %v, want Teams", game.PlayFormat)
	}
}

func TestCreateHonorsCustomTimings(t *testing.T) {
	t.Parallel()
	game := mustCreate(t, NewRegistry(), domain.GameParams{
		TurnDurations:        domain.TurnDurations{3 * time.Second, 0, 5 * time.Second},
		IntermissionDuration: 2 * time.Second,
	})
	// A zero Round falls back to the default on its own; the others keep their values.
	want := domain.TurnDurations{3 * time.Second, domain.DefaultTurnDuration, 5 * time.Second}
	if game.TurnDurations != want {
		t.Fatalf("TurnDurations = %v, want %v", game.TurnDurations, want)
	}
	if game.IntermissionDuration != 2*time.Second {
		t.Fatalf("IntermissionDuration = %v, want 2s", game.IntermissionDuration)
	}
}

func TestGameParamsRejectsOutOfBounds(t *testing.T) {
	t.Parallel()
	_, err := domain.NormalizeGameParams(domain.GameParams{TurnDurations: domain.TurnDurations{0, 500 * time.Millisecond}})
	var cmdErr domain.CommandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != domain.SettingsBoundsCode {
		t.Fatalf("normalize short turn = %v, want %s", err, domain.SettingsBoundsCode)
	}
	_, err = domain.NormalizeGameParams(domain.GameParams{IntermissionDuration: 45 * time.Second})
	if !errors.As(err, &cmdErr) || cmdErr.Code != domain.SettingsBoundsCode {
		t.Fatalf("normalize long intermission = %v, want %s", err, domain.SettingsBoundsCode)
	}
}

func TestPickTeamUpdatesPlayer(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara")
	teamID := game.Teams[0].ID
	if _, err := reg.PickTeam(game.ID, players[0].Player.ID, teamID); err != nil {
		t.Fatalf("PickTeam: %v", err)
	}
	if got := reg.Get(game.ID).PlayerByID(players[0].Player.ID).TeamID; got != teamID {
		t.Fatalf("TeamID = %q, want %q", got, teamID)
	}
}

func TestLockRosterRejectedWhenNotReady(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	joinPlayers(t, reg, game.ID, "Mara", "Theo")

	stage, quota, seq, err := reg.LockRoster(game.ID, asHost(t, reg, game.ID))
	_ = stage
	_ = quota
	_ = seq
	var cmdErr domain.CommandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != "ROSTER_NOT_READY" {
		t.Fatalf("LockRoster error = %v, want ROSTER_NOT_READY", err)
	}
}

func TestLockRosterAdvancesToSubmission(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)

	stage, entriesPerPlayer, _, err := reg.LockRoster(game.ID, asHost(t, reg, game.ID))
	if err != nil {
		t.Fatalf("LockRoster: %v", err)
	}
	if stage != domain.StageSubmission.String() {
		t.Fatalf("stage = %q, want submission", stage)
	}
	if entriesPerPlayer != domain.DefaultEntriesPerPlayer {
		t.Fatalf("entriesPerPlayer = %d, want %d", entriesPerPlayer, domain.DefaultEntriesPerPlayer)
	}
	if reg.Get(game.ID).Stage != domain.StageSubmission {
		t.Fatalf("stored stage = %v, want submission", reg.Get(game.ID).Stage)
	}
}

func TestAddRemoveTeamBounds(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	_ = joinPlayers(t, reg, game.ID, "Host")

	for range domain.MaxTeams - 2 {
		if _, _, err := reg.AddTeam(game.ID, asHost(t, reg, game.ID), ""); err != nil {
			t.Fatalf("AddTeam: %v", err)
		}
	}
	if _, _, err := reg.AddTeam(game.ID, asHost(t, reg, game.ID), ""); err == nil {
		t.Fatal("AddTeam past max should fail")
	}

	stored := reg.Get(game.ID)
	for len(stored.Teams) > domain.MinTeams {
		last := stored.Teams[len(stored.Teams)-1].ID
		if _, err := reg.RemoveTeam(game.ID, asHost(t, reg, game.ID), last); err != nil {
			t.Fatalf("RemoveTeam empty team: %v", err)
		}
		stored = reg.Get(game.ID)
	}
	if _, err := reg.RemoveTeam(game.ID, asHost(t, reg, game.ID), stored.Teams[0].ID); err == nil {
		t.Fatal("RemoveTeam below min should fail")
	}
}

func TestRemoveNonemptyTeamRejected(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara")
	if _, err := reg.PickTeam(game.ID, players[0].Player.ID, game.Teams[0].ID); err != nil {
		t.Fatalf("PickTeam: %v", err)
	}
	if _, err := reg.RemoveTeam(game.ID, asHost(t, reg, game.ID), game.Teams[0].ID); err == nil {
		t.Fatal("RemoveTeam on nonempty team should fail")
	}
}

func TestRenameTeam(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	_ = joinPlayers(t, reg, game.ID, "Host")
	name, _, err := reg.RenameTeam(game.ID, asHost(t, reg, game.ID), game.Teams[0].ID, "  "+renamedTeamName+"  ")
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

//nolint:funlen,paralleltest,tparallel // one shared lobby, sequential reject rows
func TestRenameTeamRejections(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	player := joinPlayers(t, reg, game.ID, "Host")[0].Player.ID
	hostID := asHost(t, reg, game.ID)
	teamID := game.Teams[0].ID
	original := game.Teams[0].Name

	cases := []struct {
		name     string
		call     func() error
		wantCode string
		keepName bool
	}{
		{
			name: "unknown team",
			call: func() error {
				_, _, err := reg.RenameTeam(game.ID, hostID, "no-such-team", renamedTeamName)
				return err
			},
			wantCode: "TEAM_NOT_FOUND",
		},
		{
			name: "blank name",
			call: func() error {
				_, _, err := reg.RenameTeam(game.ID, hostID, teamID, "")
				return err
			},
			wantCode: "NAME_INVALID",
			keepName: true,
		},
		{
			name: "whitespace name",
			call: func() error {
				_, _, err := reg.RenameTeam(game.ID, hostID, teamID, "   ")
				return err
			},
			wantCode: "NAME_INVALID",
			keepName: true,
		},
		{
			name: "too long",
			call: func() error {
				_, _, err := reg.RenameTeam(game.ID, hostID, teamID, strings.Repeat("x", domain.MaxTeamNameLen+1))
				return err
			},
			wantCode: "NAME_INVALID",
			keepName: true,
		},
		{
			name: "pick unknown team",
			call: func() error {
				_, err := reg.PickTeam(game.ID, player, "no-such-team")
				return err
			},
			wantCode: "TEAM_NOT_FOUND",
		},
		{
			name: "pick unknown player",
			call: func() error {
				_, err := reg.PickTeam(game.ID, "no-such-player", teamID)
				return err
			},
			wantCode: "PLAYER_NOT_FOUND",
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			assertCommandError(t, testCase.call(), testCase.wantCode)
			if testCase.keepName && reg.Get(game.ID).Teams[0].Name != original {
				t.Fatalf("rejected rename changed the Team name to %q", reg.Get(game.ID).Teams[0].Name)
			}
		})
	}
}

func TestAddTeamDefaultNameAvoidsCollision(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg) // defaults: "Team 1", "Team 2"
	_ = joinPlayers(t, reg, game.ID, "Host")

	// Grow to three so a removal is allowed, drop "Team 1", then auto-add: the freed name is
	// reused rather than producing a second "Team 3" (which a naive len()+1 default would).
	if _, _, err := reg.AddTeam(game.ID, asHost(t, reg, game.ID), ""); err != nil {
		t.Fatalf("AddTeam grow: %v", err)
	}
	if _, err := reg.RemoveTeam(game.ID, asHost(t, reg, game.ID), game.Teams[0].ID); err != nil {
		t.Fatalf("RemoveTeam: %v", err)
	}
	added, _, err := reg.AddTeam(game.ID, asHost(t, reg, game.ID), "")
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

func TestUpdateSettingsHonorsBounds(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	_ = joinPlayers(t, reg, game.ID, "Host")
	low := domain.MinEntriesPerPlayer - 1
	high := domain.MaxEntriesPerPlayer + 1
	if _, err := reg.UpdateSettings(game.ID, asHost(t, reg, game.ID), &low, nil, nil, nil); err == nil {
		t.Fatal("entries below min should fail")
	}
	if _, err := reg.UpdateSettings(game.ID, asHost(t, reg, game.ID), &high, nil, nil, nil); err == nil {
		t.Fatal("entries above max should fail")
	}
	// Each Round is validated on its own, so one bad Round rejects the whole set.
	badTurns := map[string][]int{
		"off step":  {60, 35, 60}, // within range but off the 15s step
		"below min": {60, 60, domain.LobbyMinTurnDurationSec - 1},
		"above max": {domain.LobbyMaxTurnDurationSec + 1, 60, 60},
		"too few":   {60, 60},
		"too many":  {60, 60, 60, 60},
		"empty":     {},
		"zero":      {0, 60, 60},
	}
	for name, turns := range badTurns {
		_, err := reg.UpdateSettings(game.ID, asHost(t, reg, game.ID), nil, turns, nil, nil)
		if err == nil {
			t.Fatalf("turns %s %v should fail", name, turns)
		}
		assertCommandError(t, err, domain.SettingsBoundsCode)
	}
}

func TestUpdateSettingsAppliesValues(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	_ = joinPlayers(t, reg, game.ID, "Host")
	wantN := 8
	wantTurns := [domain.TotalRounds]int{60, 90, 30}
	settings, err := reg.UpdateSettings(game.ID, asHost(t, reg, game.ID), &wantN, wantTurns[:], nil, nil)
	if err != nil {
		t.Fatalf("UpdateSettings: %v", err)
	}
	if settings.Settings.EntriesPerPlayer != wantN {
		t.Fatalf("wire entries = %d, want %d", settings.Settings.EntriesPerPlayer, wantN)
	}
	if settings.Settings.TurnDurationsSec != wantTurns {
		t.Fatalf("wire turns = %v, want %v", settings.Settings.TurnDurationsSec, wantTurns)
	}
	stored := reg.Get(game.ID)
	if stored.EntriesPerPlayer != wantN {
		t.Fatalf("stored entries = %d, want %d", stored.EntriesPerPlayer, wantN)
	}
	if stored.TurnDurations.Seconds() != wantTurns {
		t.Fatalf("stored turns = %v, want %v", stored.TurnDurations, wantTurns)
	}
}

// A mixed batch must not apply the valid field when a later field fails validation.
func TestUpdateSettingsMixedBatchIsAtomic(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	_ = joinPlayers(t, reg, game.ID, "Host")
	beforeEntries := game.EntriesPerPlayer
	beforeTurns := game.TurnDurations
	wantN := 8
	badTurns := []int{90, 35, 30} // Round 2 is within numeric range but off the 15s step
	_, err := reg.UpdateSettings(game.ID, asHost(t, reg, game.ID), &wantN, badTurns, nil, nil)
	assertCommandError(t, err, domain.SettingsBoundsCode)
	stored := reg.Get(game.ID)
	if stored.EntriesPerPlayer != beforeEntries {
		t.Fatalf("entries = %d after rejected batch, want unchanged %d", stored.EntriesPerPlayer, beforeEntries)
	}
	if stored.TurnDurations != beforeTurns {
		t.Fatalf("turns = %v after rejected batch, want unchanged %v", stored.TurnDurations, beforeTurns)
	}
}

//nolint:paralleltest,tparallel // one post-lock Game, sequential setting rows
func TestUpdateSettingsFrozenAfterLock(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	teamsGame := mustCreate(t, reg)
	teamsPlayers := joinPlayers(t, reg, teamsGame.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, teamsGame.ID, teamsGame.Teams[0].ID, teamsGame.Teams[1].ID, teamsPlayers)
	lockRosterOK(t, reg, teamsGame.ID)

	ffaGame := mustCreate(t, reg)
	joinPlayers(t, reg, ffaGame.ID, "Mara", "Theo")
	hostID := asHost(t, reg, ffaGame.ID)
	if _, err := reg.SetPlayFormat(ffaGame.ID, hostID, domain.PlayFormatFreeForAll.String()); err != nil {
		t.Fatalf("SetPlayFormat: %v", err)
	}
	lockRosterOK(t, reg, ffaGame.ID)

	wantN := 8
	drawing := domain.Round2ModeDrawing.String()
	cases := []struct {
		name     string
		call     func() error
		wantCode string
	}{
		{
			name: "entries",
			call: func() error {
				_, err := reg.UpdateSettings(teamsGame.ID, asHost(t, reg, teamsGame.ID), &wantN, nil, nil, nil)
				return err
			},
			wantCode: wrongStageCode,
		},
		{
			name: "play format",
			call: func() error {
				_, err := reg.SetPlayFormat(ffaGame.ID, asHost(t, reg, ffaGame.ID), domain.PlayFormatTeams.String())
				return err
			},
			wantCode: wrongStageCode,
		},
		{
			name: "turn durations",
			call: func() error {
				_, err := reg.UpdateSettings(teamsGame.ID, asHost(t, reg, teamsGame.ID), nil, []int{90, 90, 90}, nil, nil)
				return err
			},
			wantCode: wrongStageCode,
		},
		{
			name: "round2 mode",
			call: func() error {
				_, err := reg.UpdateSettings(teamsGame.ID, asHost(t, reg, teamsGame.ID), nil, nil, &drawing, nil)
				return err
			},
			wantCode: wrongStageCode,
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			assertCommandError(t, testCase.call(), testCase.wantCode)
		})
	}
}

func TestLockRosterPreservesConfiguredSettings(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	wantN := 8
	wantTurns := [domain.TotalRounds]int{45, 120, 30}
	if _, err := reg.UpdateSettings(game.ID, asHost(t, reg, game.ID), &wantN, wantTurns[:], nil, nil); err != nil {
		t.Fatalf("UpdateSettings: %v", err)
	}
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	stage, entriesPerPlayer, _, err := reg.LockRoster(game.ID, asHost(t, reg, game.ID))
	if err != nil {
		t.Fatalf("LockRoster: %v", err)
	}
	if stage != domain.StageSubmission.String() || entriesPerPlayer != wantN {
		t.Fatalf("lock result stage=%q entries=%d, want submission %d", stage, entriesPerPlayer, wantN)
	}
	stored := reg.Get(game.ID)
	if stored.TurnDurations.Seconds() != wantTurns {
		t.Fatalf("stored turns = %v, want %v", stored.TurnDurations, wantTurns)
	}
}

func TestSubmissionHonorsConfiguredN(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	wantN := 8
	if _, err := reg.UpdateSettings(game.ID, asHost(t, reg, game.ID), &wantN, nil, nil, nil); err != nil {
		t.Fatalf("UpdateSettings: %v", err)
	}
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)
	playerID := players[0].Player.ID
	for i := range wantN {
		if _, err := reg.SubmitEntry(game.ID, playerID, fmt.Sprintf("entry %d", i)); err != nil {
			t.Fatalf("SubmitEntry %d: %v", i, err)
		}
	}
	if _, err := reg.SubmitEntry(game.ID, playerID, "one too many"); err == nil {
		t.Fatal("SubmitEntry past configured N should fail")
	}
}

func TestSetPlayFormatClearsAssignments(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	result, err := reg.SetPlayFormat(game.ID, asHost(t, reg, game.ID), domain.PlayFormatFreeForAll.String())
	if err != nil {
		t.Fatalf("SetPlayFormat: %v", err)
	}
	if result.Settings.PlayFormat != domain.PlayFormatFreeForAll.String() {
		t.Fatalf("wire format = %q, want %q", result.Settings.PlayFormat, domain.PlayFormatFreeForAll)
	}
	if len(result.Cleared) != 2 {
		t.Fatalf("cleared = %v, want both players", result.Cleared)
	}
	for _, moved := range result.Cleared {
		if moved.TeamID != "" {
			t.Fatalf("cleared %+v, want an empty TeamID (the Bench)", moved)
		}
	}
	stored := reg.Get(game.ID)
	if stored.PlayFormat != domain.PlayFormatFreeForAll {
		t.Fatalf("stored format = %v, want FFA", stored.PlayFormat)
	}
	for _, player := range stored.Players {
		if player.TeamID != "" {
			t.Fatalf("player %q still on team %q", player.Nickname, player.TeamID)
		}
	}
}

func TestPickTeamRejectedInFFA(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo")
	if _, err := reg.SetPlayFormat(game.ID, asHost(t, reg, game.ID), domain.PlayFormatFreeForAll.String()); err != nil {
		t.Fatalf("SetPlayFormat: %v", err)
	}
	_, err := reg.PickTeam(game.ID, players[0].Player.ID, game.Teams[0].ID)
	var cmdErr domain.CommandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != domain.NotTeamsFormatCode {
		t.Fatalf("PickTeam in FFA = %v, want %s", err, domain.NotTeamsFormatCode)
	}
}

func TestLockRosterFFARequiresTwoPlayers(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	joinPlayers(t, reg, game.ID, "Mara")
	if _, err := reg.SetPlayFormat(game.ID, asHost(t, reg, game.ID), domain.PlayFormatFreeForAll.String()); err != nil {
		t.Fatalf("SetPlayFormat: %v", err)
	}
	stage, quota, seq, err := reg.LockRoster(game.ID, asHost(t, reg, game.ID))
	_ = stage
	_ = quota
	_ = seq
	var cmdErr domain.CommandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != "ROSTER_NOT_READY" {
		t.Fatalf("LockRoster with 1 player = %v, want ROSTER_NOT_READY", err)
	}
}

func TestLockRosterFFASucceedsWithTwoPlayers(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	joinPlayers(t, reg, game.ID, "Mara", "Theo")
	if _, err := reg.SetPlayFormat(game.ID, asHost(t, reg, game.ID), domain.PlayFormatFreeForAll.String()); err != nil {
		t.Fatalf("SetPlayFormat: %v", err)
	}
	stage, _, _, err := reg.LockRoster(game.ID, asHost(t, reg, game.ID))
	if err != nil {
		t.Fatalf("LockRoster: %v", err)
	}
	if stage != domain.StageSubmission.String() {
		t.Fatalf("stage = %q, want submission", stage)
	}
}

// A new Game defaults Round 2 to Drawing; the local engine mirrors this in createLocalGame.
func TestCreateDefaultsRound2ToDrawing(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game, err := reg.Create()
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if game.Round2Mode != domain.Round2ModeDrawing {
		t.Fatalf("Round2Mode = %v, want drawing", game.Round2Mode)
	}
}
