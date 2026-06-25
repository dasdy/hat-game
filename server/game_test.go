package main

import (
	"errors"
	"strings"
	"testing"
	"time"
)

func TestRegistryCreateAssignsUniqueIDsAndCodes(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()

	const wantGames = 200
	seenIDs := map[string]bool{}
	seenCodes := map[string]bool{}
	for range wantGames {
		game := reg.Create()
		if game.ID == "" || game.JoinCode == "" {
			t.Fatalf("created game missing id/join code: %+v", game)
		}
		if game.Stage != StageConfiguration {
			t.Fatalf("new game stage = %v, want configuration", game.Stage)
		}
		if seenIDs[game.ID] {
			t.Fatalf("duplicate id %q", game.ID)
		}
		if seenCodes[game.JoinCode] {
			t.Fatalf("duplicate join code %q", game.JoinCode)
		}
		seenIDs[game.ID] = true
		seenCodes[game.JoinCode] = true
	}

	if reg.Len() != wantGames {
		t.Fatalf("registry len = %d, want %d", reg.Len(), wantGames)
	}
}

func TestRegistryGetAndDelete(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()

	if got := reg.Get(game.ID); got == nil || got.ID != game.ID {
		t.Fatalf("Get(%q) = %v, want the created game", game.ID, got)
	}
	if got := reg.Get("nope"); got != nil {
		t.Fatalf("Get(unknown) = %v, want nil", got)
	}

	reg.Delete(game.ID)
	if got := reg.Get(game.ID); got != nil {
		t.Fatalf("Get after delete = %v, want nil", got)
	}
	reg.Delete(game.ID) // second delete is a no-op
}

func TestRegistrySnapshotIsACopy(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()

	snap := reg.Snapshot()
	if len(snap) != 1 {
		t.Fatalf("snapshot len = %d, want 1", len(snap))
	}
	// Mutating the snapshot must not touch the stored game.
	snap[0].Stage = StageFinished
	if reg.Get(game.ID).Stage != StageConfiguration {
		t.Fatalf("snapshot mutation leaked into registry")
	}
}

func TestStageString(t *testing.T) {
	t.Parallel()
	cases := map[Stage]string{
		StageConfiguration: "configuration",
		StageSubmission:    "submission",
		StagePlay:          "play",
		StageFinished:      "finished",
		Stage(99):          "unknown",
	}
	for stage, want := range cases {
		if got := stage.String(); got != want {
			t.Fatalf("Stage(%d).String() = %q, want %q", stage, got, want)
		}
	}
}

func TestRecordProgressBumpsClock(t *testing.T) {
	t.Parallel()
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(created)
	game := reg.Create()

	// Advance the clock, then record progress and confirm the no-progress clock moved.
	later := created.Add(3 * time.Minute)
	reg.now = func() time.Time { return later }
	if !reg.RecordProgress(game.ID) {
		t.Fatalf("RecordProgress reported a missing game")
	}
	if got := reg.Get(game.ID).LastProgressAt; !got.Equal(later) {
		t.Fatalf("LastProgressAt = %v, want %v", got, later)
	}
}

func TestRecordProgressUnknownGame(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	if reg.RecordProgress("does-not-exist") {
		t.Fatalf("RecordProgress on unknown game returned true")
	}
}

func TestGetByJoinCode(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()

	// Lookup is case-insensitive and trims surrounding whitespace.
	if id, ok := reg.GetByJoinCode("  " + strings.ToLower(game.JoinCode) + " "); !ok || id != game.ID {
		t.Fatalf("GetByJoinCode = (%q, %v), want (%q, true)", id, ok, game.ID)
	}
	if id, ok := reg.GetByJoinCode("ZZZZZ"); ok || id != "" {
		t.Fatalf("GetByJoinCode(unknown) = (%q, %v), want (\"\", false)", id, ok)
	}
}

func TestJoinAssignsHostToFirstPlayerOnly(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()

	first, err := reg.Join(game.ID, "Mara", "")
	if err != nil {
		t.Fatalf("first join: %v", err)
	}
	if !first.Player.IsHost || first.HostID != first.Player.ID {
		t.Fatalf("first player isHost=%v hostID=%q, want host = %q", first.Player.IsHost, first.HostID, first.Player.ID)
	}
	if !first.Player.Connected {
		t.Fatalf("first player should join connected")
	}
	if first.Token == "" {
		t.Fatalf("first join issued an empty rejoin token")
	}

	second, err := reg.Join(game.ID, "Theo", "")
	if err != nil {
		t.Fatalf("second join: %v", err)
	}
	if second.Player.IsHost {
		t.Fatalf("second player should not be host")
	}
	if second.HostID != first.Player.ID {
		t.Fatalf("host changed to %q on second join, want %q", second.HostID, first.Player.ID)
	}
}

func TestJoinRejections(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	playing := reg.Create()
	reg.Get(playing.ID).Stage = StagePlay
	lobby := reg.Create()

	cases := []struct {
		name     string
		gameID   string
		nickname string
		wantCode string
	}{
		{"out of stage", playing.ID, "Mara", "WRONG_STAGE"},
		{"blank nickname", lobby.ID, "   ", "NICKNAME_INVALID"},
		{"unknown game", "nope", "Mara", "GAME_NOT_FOUND"},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			t.Parallel()
			_, err := reg.Join(testCase.gameID, testCase.nickname, "")
			var cmdErr commandError
			if !errors.As(err, &cmdErr) || cmdErr.Code != testCase.wantCode {
				t.Fatalf("join error = %v, want %s", err, testCase.wantCode)
			}
		})
	}
}

func TestDisconnectHoldsSeat(t *testing.T) {
	t.Parallel()
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(created)
	game := reg.Create()
	host, _ := reg.Join(game.ID, "Mara", "")

	// Disconnect marks the seat held, not removed: the Player stays in the roster, the Host
	// title is untouched, and the drop is timestamped.
	if !reg.Disconnect(game.ID, host.Player.ID) {
		t.Fatalf("Disconnect reported no change for a connected seat")
	}
	stored := reg.Get(game.ID)
	player := stored.playerByID(host.Player.ID)
	if player == nil {
		t.Fatalf("disconnected seat was removed from the roster")
	}
	if player.Connected {
		t.Fatalf("disconnected seat still marked connected")
	}
	if !player.DisconnectedAt.Equal(created) {
		t.Fatalf("DisconnectedAt = %v, want %v", player.DisconnectedAt, created)
	}
	if stored.HostID != host.Player.ID {
		t.Fatalf("Host title moved on a bare disconnect: hostID=%q", stored.HostID)
	}
	// A second disconnect of the same seat is a no-op; an unknown seat reports no change.
	if reg.Disconnect(game.ID, host.Player.ID) {
		t.Fatalf("second Disconnect of a held seat reported a change")
	}
	if reg.Disconnect(game.ID, "ghost") {
		t.Fatalf("Disconnect of an absent seat reported a change")
	}
}

//nolint:cyclop // reclaim path covers stage, token, and roster invariants together
func TestJoinReclaimsSeatByToken(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()
	host, _ := reg.Join(game.ID, "Mara", "")
	reg.Get(game.ID).Stage = StagePlay // reclaim must work in any stage, not just Configuration
	reg.Disconnect(game.ID, host.Player.ID)

	again, err := reg.Join(game.ID, "Mara", host.Token)
	if err != nil {
		t.Fatalf("reclaim join: %v", err)
	}
	if !again.Reconnected {
		t.Fatalf("reclaim did not report Reconnected")
	}
	if again.Player.ID != host.Player.ID {
		t.Fatalf("reclaim issued a new id %q, want the held seat %q", again.Player.ID, host.Player.ID)
	}
	if again.Token != host.Token {
		t.Fatalf("reclaim rotated the rejoin token")
	}
	if !again.Player.Connected || !again.Player.IsHost {
		t.Fatalf("reclaimed seat = %+v, want connected host", again.Player)
	}
	if p := reg.Get(game.ID).playerByID(host.Player.ID); p == nil || !p.Connected {
		t.Fatalf("reclaim did not clear the disconnected mark")
	}
	if len(reg.Get(game.ID).Players) != 1 {
		t.Fatalf("reclaim created a duplicate seat: roster = %d", len(reg.Get(game.ID).Players))
	}

	// An unknown token in Play falls through to the new-seat path and is rejected by stage.
	if _, err := reg.Join(game.ID, "Theo", "stale-token"); err == nil {
		t.Fatalf("stale token mid-Play should fall through to a rejected new join")
	}
}

func TestSweepGraceTransfersHostAfterWindow(t *testing.T) {
	t.Parallel()
	dropped := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(dropped)
	game := reg.Create()
	host, _ := reg.Join(game.ID, "Mara", "")
	guest, _ := reg.Join(game.ID, "Theo", "")
	reg.Disconnect(game.ID, host.Player.ID)

	// Within the grace window the Host is retained.
	if changes := reg.SweepGrace(dropped.Add(graceWindow)); len(changes) != 0 {
		t.Fatalf("host transferred within grace: %v", changes)
	}
	if reg.Get(game.ID).HostID != host.Player.ID {
		t.Fatalf("host changed within grace")
	}

	// Past the grace window the role hands off to the connected guest.
	changes := reg.SweepGrace(dropped.Add(graceWindow + time.Second))
	if len(changes) != 1 || changes[0].GameID != game.ID || changes[0].HostID != guest.Player.ID {
		t.Fatalf("grace sweep = %v, want host -> %q", changes, guest.Player.ID)
	}
	if reg.Get(game.ID).HostID != guest.Player.ID {
		t.Fatalf("host = %q after grace, want %q", reg.Get(game.ID).HostID, guest.Player.ID)
	}
	// Idempotent: the new Host is connected, so a later sweep finds nothing to do.
	if changes := reg.SweepGrace(dropped.Add(time.Hour)); len(changes) != 0 {
		t.Fatalf("grace sweep repeated a settled transfer: %v", changes)
	}
}

func TestSweepGraceKeepsHostWhenNoConnectedSuccessor(t *testing.T) {
	t.Parallel()
	dropped := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(dropped)
	game := reg.Create()
	host, _ := reg.Join(game.ID, "Mara", "")
	guest, _ := reg.Join(game.ID, "Theo", "")
	reg.Disconnect(game.ID, host.Player.ID)
	reg.Disconnect(game.ID, guest.Player.ID)

	// Both seats are held: with nobody connected to take over, the role stays put.
	if changes := reg.SweepGrace(dropped.Add(graceWindow + time.Second)); len(changes) != 0 {
		t.Fatalf("host transferred with no connected successor: %v", changes)
	}
	if reg.Get(game.ID).HostID != host.Player.ID {
		t.Fatalf("host moved with no connected successor")
	}
}

func TestJoinReclaimAfterTransferReturnsAsPlainPlayer(t *testing.T) {
	t.Parallel()
	dropped := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(dropped)
	game := reg.Create()
	host, _ := reg.Join(game.ID, "Mara", "")
	guest, _ := reg.Join(game.ID, "Theo", "")
	reg.Disconnect(game.ID, host.Player.ID)
	reg.SweepGrace(dropped.Add(graceWindow + time.Second)) // guest is Host now

	// The original Host returns after losing the role: reclaim restores the seat but not the title.
	again, err := reg.Join(game.ID, "Mara", host.Token)
	if err != nil {
		t.Fatalf("reclaim after transfer: %v", err)
	}
	if again.Player.IsHost || again.HostID != guest.Player.ID {
		t.Fatalf("returning Host reclaimed the title: isHost=%v hostID=%q", again.Player.IsHost, again.HostID)
	}
}

// withClock returns a registry whose creation timestamps use a fixed clock, so tests can
// place games at a precise point in time.
func withClock(now time.Time) *Registry {
	r := NewRegistry()
	r.now = func() time.Time { return now }
	return r
}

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

func joinPlayers(t *testing.T, reg *Registry, gameID string, names ...string) []joinResult {
	t.Helper()
	results := make([]joinResult, 0, len(names))
	for _, name := range names {
		result, err := reg.Join(gameID, name, "")
		if err != nil {
			t.Fatalf("join %q: %v", name, err)
		}
		results = append(results, result)
	}
	return results
}

func assignAllToTeams(t *testing.T, reg *Registry, gameID string, teamA, teamB string, players []joinResult) {
	t.Helper()
	for i, player := range players {
		teamID := teamA
		if i >= 2 {
			teamID = teamB
		}
		if err := reg.PickTeam(gameID, player.Player.ID, teamID); err != nil {
			t.Fatalf("pick team for %q: %v", player.Player.Nickname, err)
		}
	}
}

func lockRosterOK(t *testing.T, reg *Registry, gameID string) {
	t.Helper()
	if _, _, err := reg.LockRoster(gameID); err != nil {
		t.Fatalf("LockRoster: %v", err)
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

func TestStartPlaySealsHatAnonymized(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()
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

	stage, hatSize, err := reg.StartPlay(game.ID)
	if err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	if stage != "play" || hatSize != 2 {
		t.Fatalf("StartPlay = (%q, %d), want (play, 2)", stage, hatSize)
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
	game := reg.Create()
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)

	for range defaultEntriesPerPlayer {
		if _, err := reg.SubmitEntry(game.ID, players[0].Player.ID, "word"); err != nil {
			t.Fatalf("SubmitEntry: %v", err)
		}
	}
	if _, err := reg.SubmitEntry(game.ID, players[0].Player.ID, "one more"); err == nil {
		t.Fatal("SubmitEntry past limit should fail")
	}
}

func TestStartPlayPartialSeal(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)

	_, err := reg.SubmitEntry(game.ID, players[2].Player.ID, "only one")
	if err != nil {
		t.Fatalf("SubmitEntry: %v", err)
	}
	_, hatSize, err := reg.StartPlay(game.ID)
	if err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	if hatSize != 1 {
		t.Fatalf("hat size = %d, want 1 (partial seal)", hatSize)
	}
}

func TestRenameTeam(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()
	name, err := reg.RenameTeam(game.ID, game.Teams[0].ID, "  Blues  ")
	if err != nil {
		t.Fatalf("RenameTeam: %v", err)
	}
	if name != "Blues" {
		t.Fatalf("returned name = %q, want Blues", name)
	}
	if reg.Get(game.ID).Teams[0].Name != "Blues" {
		t.Fatalf("stored name = %q, want Blues", reg.Get(game.ID).Teams[0].Name)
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
