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

	result, err := reg.StartPlay(game.ID)
	if err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	if result.Stage != "play" || result.HatSize != 2 {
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
	result, err := reg.StartPlay(game.ID)
	if err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	if result.HatSize != 1 {
		t.Fatalf("hat size = %d, want 1 (partial seal)", result.HatSize)
	}
}

// reachPlay drives a fresh 4-player game (two per team) through to Play, seeding the Hat with
// the given entries authored by the first Player. It returns the registry, game id, the joined
// Players, and the two Team IDs in TeamOrder order.
func reachPlay(t *testing.T, reg *Registry, entries ...string) (string, []joinResult, string, string) {
	t.Helper()
	game := reg.Create()
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	teamA, teamB := game.Teams[0].ID, game.Teams[1].ID
	assignAllToTeams(t, reg, game.ID, teamA, teamB, players)
	lockRosterOK(t, reg, game.ID)
	for _, text := range entries {
		if _, err := reg.SubmitEntry(game.ID, players[0].Player.ID, text); err != nil {
			t.Fatalf("SubmitEntry %q: %v", text, err)
		}
	}
	if _, err := reg.StartPlay(game.ID); err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	return game.ID, players, teamA, teamB
}

func TestStartPlaySetsUpRoundOneTurn(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie")

	stored := reg.Get(gameID)
	if stored.Round != 1 {
		t.Fatalf("round = %d, want 1", stored.Round)
	}
	if stored.TurnActive {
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

func TestStartTurnDrawsEntryAndSetsServerDeadline(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")

	result, err := reg.StartTurn(gameID, players[0].Player.ID)
	if err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if result.Entry.Text == "" {
		t.Fatalf("StartTurn did not draw an Entry for the Describer")
	}
	if result.Turn.Phase != turnPhaseInProgress {
		t.Fatalf("turn phase = %q, want inProgress", result.Turn.Phase)
	}
	stored := reg.Get(gameID)
	if !stored.Deadline.Equal(now.Add(turnDuration)) {
		t.Fatalf("deadline = %v, want %v (server-owned)", stored.Deadline, now.Add(turnDuration))
	}
	if len(stored.Hat) != 1 {
		t.Fatalf("hat size after draw = %d, want 1", len(stored.Hat))
	}
}

func TestStartTurnRejectsNonDescriber(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie")

	// players[1] is on the active Team but is not the Describer for this Turn.
	_, err := reg.StartTurn(gameID, players[1].Player.ID)
	var cmdErr commandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != "NOT_DESCRIBER" {
		t.Fatalf("StartTurn by non-describer = %v, want NOT_DESCRIBER", err)
	}
}

//nolint:cyclop // one scenario asserts scoring, the next-draw, and the round boundary together
func TestGotItScoresAndDrawsNext(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	first, err := reg.GotIt(gameID, players[0].Player.ID)
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if first.Scores[teamA] != 1 {
		t.Fatalf("score after first GotIt = %d, want 1", first.Scores[teamA])
	}
	if first.Boundary != boundaryContinue {
		t.Fatalf("Turn ended early with Entries still in the Hat: boundary = %q", first.Boundary)
	}
	if first.NextEntry == nil {
		t.Fatalf("GotIt did not draw the next Entry for the Describer")
	}

	// Scoring the last Entry empties the Hat, completing the (non-final) Round: a scoreboard
	// intermission, not the end of the Game.
	second, err := reg.GotIt(gameID, players[0].Player.ID)
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if second.Scores[teamA] != 2 {
		t.Fatalf("score after second GotIt = %d, want 2", second.Scores[teamA])
	}
	if second.Boundary != boundaryRoundEnded {
		t.Fatalf("second GotIt boundary = %q, want roundEnded", second.Boundary)
	}
	if second.Round != 1 {
		t.Fatalf("finished Round = %d, want 1", second.Round)
	}
	if second.IntermissionDeadline == 0 {
		t.Fatalf("roundEnded carried no intermission deadline")
	}
	if got := second.RoundScores[0][teamA]; got != 2 {
		t.Fatalf("Round 1 subtotal for teamA = %d, want 2", got)
	}
}

func TestTurnTimeoutReturnsEntryAndPassesTurn(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	// Within the window nothing expires.
	if got := reg.ExpireTurns(now.Add(turnDuration)); len(got) != 0 {
		t.Fatalf("turn expired at the deadline boundary: %v", got)
	}
	// Past the deadline the Turn ends: the in-hand Entry returns to the Hat (no steal) and the
	// Turn passes to the next Team.
	transitions := reg.ExpireTurns(now.Add(turnDuration + time.Second))
	if len(transitions) != 1 || transitions[0].GameID != gameID {
		t.Fatalf("ExpireTurns = %v, want one transition for %q", transitions, gameID)
	}
	if transitions[0].Payload["reason"] != turnEndTimeout {
		t.Fatalf("turnEnded reason = %v, want timeout", transitions[0].Payload["reason"])
	}
	stored := reg.Get(gameID)
	if len(stored.Hat) != 2 {
		t.Fatalf("hat size after timeout = %d, want 2 (in-hand Entry returned)", len(stored.Hat))
	}
	if stored.TurnActive {
		t.Fatalf("Turn still active after timeout")
	}
	if stored.activeTeamID() != teamB {
		t.Fatalf("active team after timeout = %q, want next team %q", stored.activeTeamID(), teamB)
	}
	_ = teamA
}

func TestDescriberRotatesAcrossTurns(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, _ := reachPlay(t, reg, "a", "b", "c", "d")

	// Drive three Turns to timeout and record who described each. Members: teamA = {p0,p1},
	// teamB = {p2,p3}. Round-robin teams with per-team Describer rotation gives p0, p2, p1.
	want := []string{players[0].Player.ID, players[2].Player.ID, players[1].Player.ID}
	deadline := now
	for turn, describerID := range want {
		stored := reg.Get(gameID)
		if stored.DescriberID != describerID {
			t.Fatalf("turn %d describer = %q, want %q", turn, stored.DescriberID, describerID)
		}
		if _, err := reg.StartTurn(gameID, describerID); err != nil {
			t.Fatalf("turn %d StartTurn: %v", turn, err)
		}
		deadline = deadline.Add(turnDuration + time.Second)
		reg.ExpireTurns(deadline)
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

// playRoundToBoundary starts the current Describer's Turn and marks every Entry guessed until the
// Hat empties (no clock advance, so one Turn drains it), returning the round-boundary result.
func playRoundToBoundary(t *testing.T, reg *Registry, gameID string) gotItResult {
	t.Helper()
	describer := reg.Get(gameID).DescriberID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	for {
		res, err := reg.GotIt(gameID, describer)
		if err != nil {
			t.Fatalf("GotIt: %v", err)
		}
		if res.Boundary != boundaryContinue {
			return res
		}
	}
}

//nolint:cyclop // one scenario asserts the intermission gate, refill, pointer carry, and rotation
func TestRoundEndAutoAdvancesToNextTeam(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")

	res := playRoundToBoundary(t, reg, gameID)
	if res.Boundary != boundaryRoundEnded {
		t.Fatalf("Round 1 boundary = %q, want roundEnded", res.Boundary)
	}
	stored := reg.Get(gameID)
	if stored.Stage != StagePlay || stored.Round != 1 {
		t.Fatalf("after Round 1 end: stage=%v round=%d, want play/1 (intermission)", stored.Stage, stored.Round)
	}
	if stored.IntermissionUntil.IsZero() {
		t.Fatalf("intermission deadline not set after Round 1")
	}

	// Before the deadline, nothing advances.
	if got := reg.AdvanceIntermissions(now); len(got) != 0 {
		t.Fatalf("intermission advanced early: %d transitions", len(got))
	}
	// After the deadline, Round 2 auto-advances.
	transitions := reg.AdvanceIntermissions(now.Add(intermissionDuration + time.Second))
	if len(transitions) != 1 {
		t.Fatalf("AdvanceIntermissions = %d transitions, want 1", len(transitions))
	}
	stored = reg.Get(gameID)
	if stored.Round != 2 {
		t.Fatalf("round after advance = %d, want 2", stored.Round)
	}
	if len(stored.Hat) != 2 {
		t.Fatalf("Hat refilled to %d, want 2 (same Entries)", len(stored.Hat))
	}
	// Pointers carry forward: the next Team (teamB) opens Round 2, its first member describes,
	// and teamA's Turn count ticked.
	if stored.activeTeamID() != teamB {
		t.Fatalf("Round 2 active team = %q, want next Team %q", stored.activeTeamID(), teamB)
	}
	if stored.DescriberID != players[2].Player.ID {
		t.Fatalf("Round 2 describer = %q, want teamB first member %q", stored.DescriberID, players[2].Player.ID)
	}
	if stored.TeamTurns[teamA] != 1 {
		t.Fatalf("teamA Turn count = %d, want 1 (carried forward)", stored.TeamTurns[teamA])
	}
}

// TestRoundIntermissionDoesNotExpireTurn guards the round-boundary clock seam: when a Round ends
// in the last seconds of a Turn, the lapsed Turn deadline must not trip ExpireTurns during the
// scoreboard intermission — doing so would double-advance the rotation (once on the phantom turn
// expiry, again on the real auto-advance).
func TestRoundIntermissionDoesNotExpireTurn(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, _, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")

	if res := playRoundToBoundary(t, reg, gameID); res.Boundary != boundaryRoundEnded {
		t.Fatalf("Round 1 boundary = %q, want roundEnded", res.Boundary)
	}
	stored := reg.Get(gameID)
	// The Turn is closed the moment the Round ends, so a stale deadline can't reactivate the clock.
	if stored.TurnActive {
		t.Fatalf("Turn still active during the intermission")
	}

	// Force the original Turn deadline to sit inside the live intermission window (the Round ended
	// just before the Turn would have timed out). A sweep here must leave the intermission alone.
	stored.Deadline = now.Add(-time.Second)
	if got := reg.ExpireTurns(now); len(got) != 0 {
		t.Fatalf("ExpireTurns fired during the intermission: %v", got)
	}
	stored = reg.Get(gameID)
	if stored.Round != 1 || stored.activeTeamID() != teamA {
		t.Fatalf("rotation moved during the intermission: round=%d active=%q", stored.Round, stored.activeTeamID())
	}

	// The intermission still auto-advances exactly once, to the next Team.
	if got := reg.AdvanceIntermissions(now.Add(intermissionDuration + time.Second)); len(got) != 1 {
		t.Fatalf("AdvanceIntermissions = %d transitions, want 1", len(got))
	}
	stored = reg.Get(gameID)
	if stored.Round != 2 || stored.activeTeamID() != teamB {
		t.Fatalf("after advance: round=%d active=%q, want 2/%s", stored.Round, stored.activeTeamID(), teamB)
	}
}

//nolint:cyclop // a full three-Round playthrough asserts boundaries, cumulative + per-Round scores
func TestPlayThroughAllRoundsFinishes(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, _, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")

	// Round 1 (teamA describes) and Round 2 (teamB) end with intermissions that auto-advance.
	r1 := playRoundToBoundary(t, reg, gameID)
	if r1.Boundary != boundaryRoundEnded {
		t.Fatalf("Round 1 boundary = %q, want roundEnded", r1.Boundary)
	}
	reg.AdvanceIntermissions(now.Add(intermissionDuration + time.Second))
	r2 := playRoundToBoundary(t, reg, gameID)
	if r2.Boundary != boundaryRoundEnded {
		t.Fatalf("Round 2 boundary = %q, want roundEnded", r2.Boundary)
	}
	reg.AdvanceIntermissions(now.Add(intermissionDuration + time.Second))

	// Round 3 (teamA again) ends the Game directly — no trailing intermission.
	round3 := playRoundToBoundary(t, reg, gameID)
	if round3.Boundary != boundaryFinished {
		t.Fatalf("Round 3 boundary = %q, want finished", round3.Boundary)
	}
	if reg.Get(gameID).Stage != StageFinished {
		t.Fatalf("stage after Round 3 = %v, want finished", reg.Get(gameID).Stage)
	}

	// Cumulative scoring: each Round's 2 Entries went to the describing Team.
	// Round 1 teamA, Round 2 teamB, Round 3 teamA -> teamA 4, teamB 2.
	board := round3.Scoreboard
	if board == nil {
		t.Fatalf("finished result carried no scoreboard")
	}
	if board.Cumulative[teamA] != 4 || board.Cumulative[teamB] != 2 {
		t.Fatalf("cumulative = {A:%d B:%d}, want {A:4 B:2}", board.Cumulative[teamA], board.Cumulative[teamB])
	}
	if len(board.PerRound) != 3 {
		t.Fatalf("per-Round subtotals len = %d, want 3", len(board.PerRound))
	}
	want := []struct{ a, b int }{{2, 0}, {0, 2}, {2, 0}}
	for i, w := range want {
		if board.PerRound[i][teamA] != w.a || board.PerRound[i][teamB] != w.b {
			t.Fatalf("Round %d subtotal = {A:%d B:%d}, want {A:%d B:%d}",
				i+1, board.PerRound[i][teamA], board.PerRound[i][teamB], w.a, w.b)
		}
	}
	if len(board.Winners) != 1 || board.Winners[0] != teamA {
		t.Fatalf("winners = %v, want [%s]", board.Winners, teamA)
	}
}

func TestFinishedScoreboardShowsCoWinnersOnTie(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _, teamA, teamB := reachPlay(t, reg, "one", "two")

	// Drive a tie by hand: one Entry to each Team across the Game's Scores, then finish.
	stored := reg.Get(gameID)
	stored.Scores[teamA] = 3
	stored.Scores[teamB] = 3
	sb := stored.scoreboardWire()
	if len(sb.Winners) != 2 {
		t.Fatalf("winners = %v, want both Teams (co-winners)", sb.Winners)
	}
}
