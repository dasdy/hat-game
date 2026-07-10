package main

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

const errCodeNotYourSeat = "NOT_YOUR_SEAT"

func TestAddPlayerSeatsMultipleOnOneConnection(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	conn, _ := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, conn, "addPlayer", addPlayerCmd{Nickname: "Theo"})
	theoID := asString(t, payloadMap(t, expect(t, conn, eventWelcome))["playerId"])
	expect(t, conn, eventPlayerJoined)
	if theoID == "" {
		t.Fatal("expected theo player id")
	}
}

func TestAddPlayerThenRejectAfterLock(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, host, "addPlayer", addPlayerCmd{Nickname: "Theo"})
	theoID := asString(t, payloadMap(t, expect(t, host, eventWelcome))["playerId"])
	expect(t, host, eventPlayerJoined)

	_, guestID := joinPlayer(t, srv, game.ID, "Iris", host)
	_, fourthID := joinPlayer(t, srv, game.ID, "Jonas", host)

	stored := registry.Get(game.ID)
	teamA, teamB := stored.Teams[0].ID, stored.Teams[1].ID
	for _, assign := range []assignTeamCmd{
		{PlayerID: hostID, TeamID: teamA},
		{PlayerID: theoID, TeamID: teamA},
		{PlayerID: guestID, TeamID: teamB},
		{PlayerID: fourthID, TeamID: teamB},
	} {
		sendCommand(t, host, "assignTeam", assign)
		expect(t, host, eventPlayerTeamChanged)
	}

	sendCommand(t, host, "lockRoster", struct{}{})
	expect(t, host, eventStageChanged)

	sendCommand(t, host, "addPlayer", addPlayerCmd{Nickname: "Late"})
	env := readEnvelope(t, host)
	if env.Type != eventError {
		t.Fatalf("message type = %q, want error", env.Type)
	}
	if code := asString(t, payloadMap(t, env)["code"]); code != "ROSTER_LOCKED" {
		t.Fatalf("error code = %q, want ROSTER_LOCKED", code)
	}
}

func TestActivatePlayerDescriberSecretAfterHandoff(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	shared, hostID, theoID, gameID := sharedDeviceReachPlay(t, srv, registry)
	describerID := registry.Get(gameID).DescriberID
	if describerID != hostID && describerID != theoID {
		t.Fatalf("describer %q should be seated on shared device", describerID)
	}

	nonDescriber := theoID
	if describerID == theoID {
		nonDescriber = hostID
	}
	sendCommand(t, shared, "activatePlayer", activatePlayerCmd{PlayerID: nonDescriber})
	expect(t, shared, eventSnapshot)

	sendCommand(t, shared, "startTurn", struct{}{})
	env := readEnvelope(t, shared)
	if env.Type != eventError {
		t.Fatalf("non-describer active should not start turn, got %q", env.Type)
	}

	sendCommand(t, shared, "activatePlayer", activatePlayerCmd{PlayerID: describerID})
	expect(t, shared, eventSnapshot)
	sendCommand(t, shared, "startTurn", struct{}{})
	dturn := asObject(t, payloadMap(t, expect(t, shared, eventTurnStarted))["turn"])
	if dturn["entry"] == nil {
		t.Fatal("describer should see Entry after activation")
	}
}

func sharedDeviceReachPlay(
	t *testing.T, srv *httptest.Server, registry *Registry,
) (*websocket.Conn, string, string, string) {
	t.Helper()
	game := mustCreate(t, registry)
	shared, hostID := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, shared, "addPlayer", addPlayerCmd{Nickname: "Theo"})
	theoID := asString(t, payloadMap(t, expect(t, shared, eventWelcome))["playerId"])
	expect(t, shared, eventPlayerJoined)

	_, guestID := joinPlayer(t, srv, game.ID, "Iris", shared)
	_, fourthID := joinPlayer(t, srv, game.ID, "Jonas", shared)

	stored := registry.Get(game.ID)
	teamA, teamB := stored.Teams[0].ID, stored.Teams[1].ID
	for _, assign := range []assignTeamCmd{
		{PlayerID: hostID, TeamID: teamA},
		{PlayerID: theoID, TeamID: teamA},
		{PlayerID: guestID, TeamID: teamB},
		{PlayerID: fourthID, TeamID: teamB},
	} {
		sendCommand(t, shared, "assignTeam", assign)
		expect(t, shared, eventPlayerTeamChanged)
	}

	sendCommand(t, shared, "lockRoster", struct{}{})
	expect(t, shared, eventStageChanged)
	sendCommand(t, shared, "submitEntry", submitEntryCmd{Text: "test"})
	expect(t, shared, eventEntrySubmitted)
	sendCommand(t, shared, "startPlay", struct{}{})
	expect(t, shared, eventStageChanged)
	return shared, hostID, theoID, game.ID
}

func TestHostCommandWhileNonHostActive(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, host, "addPlayer", addPlayerCmd{Nickname: "Theo"})
	theoID := asString(t, payloadMap(t, expect(t, host, eventWelcome))["playerId"])
	expect(t, host, eventPlayerJoined)

	sendCommand(t, host, "activatePlayer", activatePlayerCmd{PlayerID: theoID})
	expect(t, host, eventSnapshot)

	stored := registry.Get(game.ID)
	sendCommand(t, host, "assignTeam", assignTeamCmd{PlayerID: hostID, TeamID: stored.Teams[0].ID})
	expect(t, host, eventPlayerTeamChanged)
	if registry.Get(game.ID).HostID != hostID {
		t.Fatal("host should remain host while guest is active")
	}
}

func TestDisconnectMarksAllSeatedPlayers(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	shared, hostID := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, shared, "addPlayer", addPlayerCmd{Nickname: "Theo"})
	theoID := asString(t, payloadMap(t, expect(t, shared, eventWelcome))["playerId"])
	expect(t, shared, eventPlayerJoined)
	_ = theoID

	_ = shared.Close()

	for _, id := range []string{hostID, theoID} {
		waitDisconnected(t, registry, game.ID, id)
	}
}

// waitDisconnected polls until a Player is marked disconnected, tolerating the async grace
// handling that runs on the dropped connection's read pump (a fixed sleep is racy under -race).
func waitDisconnected(t *testing.T, registry *Registry, gameID, playerID string) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if connected, found := registry.PlayerConnected(gameID, playerID); found && !connected {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("player %s should be disconnected", playerID)
}

func TestReclaimSeatsPartialSuccess(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	shared, hostID := joinPlayer(t, srv, game.ID, "Mara")
	hostToken := registry.Get(game.ID).playerByID(hostID).RejoinToken
	sendCommand(t, shared, "addPlayer", addPlayerCmd{Nickname: "Theo"})
	theoWelcome := payloadMap(t, expect(t, shared, eventWelcome))
	theoID := asString(t, theoWelcome["playerId"])
	theoToken := asString(t, theoWelcome["rejoinToken"])
	expect(t, shared, eventPlayerJoined)
	_ = shared.Close()
	time.Sleep(50 * time.Millisecond)

	conn := dialGame(t, srv, game.ID)
	expect(t, conn, eventSnapshot)
	sendCommand(t, conn, "reclaimSeats", reclaimSeatsCmd{
		RejoinTokens:   []string{hostToken, theoToken, "bogus-token"},
		ActivePlayerID: theoID,
	})
	reclaimed := payloadMap(t, expect(t, conn, eventSeatsReclaimed))
	bound, _ := reclaimed["bound"].([]any)
	if len(bound) != 2 {
		t.Fatalf("bound = %d, want 2", len(bound))
	}
	failed, _ := reclaimed["failed"].([]any)
	if len(failed) != 1 {
		t.Fatalf("failed = %d, want 1", len(failed))
	}
	if active := asString(t, reclaimed["activePlayerId"]); active != theoID {
		t.Fatalf("activePlayerId = %q, want %q", active, theoID)
	}
	expect(t, conn, eventPlayerJoined)
	expect(t, conn, eventPlayerJoined)
	expect(t, conn, eventSnapshot)

	connected, found := registry.PlayerConnected(game.ID, hostID)
	if !found || !connected {
		t.Fatal("host should be reconnected")
	}
}

func TestActivatePlayerRejectedMidTurn(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	gameID, conns, _ := reachPlayWS(t, srv, registry)
	game := registry.Get(gameID)
	describer := conns[game.DescriberID]
	sendCommand(t, describer, "startTurn", struct{}{})
	expect(t, describer, eventTurnStarted)

	sendCommand(t, describer, "activatePlayer", activatePlayerCmd{PlayerID: game.DescriberID})
	env := readEnvelope(t, describer)
	if env.Type != eventError {
		t.Fatalf("message type = %q, want error", env.Type)
	}
	if code := asString(t, payloadMap(t, env)["code"]); code != "NOT_HANDOFF_SAFE" {
		t.Fatalf("error code = %q, want NOT_HANDOFF_SAFE", code)
	}
}

func TestSecondJoinRejected(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	conn, _ := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, conn, "join", joinCmd{Nickname: "Again"})
	env := readEnvelope(t, conn)
	if env.Type != eventError {
		t.Fatalf("message type = %q, want error", env.Type)
	}
	if code := asString(t, payloadMap(t, env)["code"]); code != "ALREADY_JOINED" {
		t.Fatalf("error code = %q, want ALREADY_JOINED", code)
	}
}

func TestReclaimSeatDropsOldBinding(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	oldConn, hostID := joinPlayer(t, srv, game.ID, "Mara")
	token := registry.Get(game.ID).playerByID(hostID).RejoinToken

	newConn := dialGame(t, srv, game.ID)
	expect(t, newConn, eventSnapshot)
	sendCommand(t, newConn, "reclaimSeats", reclaimSeatsCmd{RejoinTokens: []string{token}})
	expect(t, newConn, eventSeatsReclaimed)
	expect(t, newConn, eventPlayerJoined)
	expect(t, newConn, eventSnapshot)

	// The old tab shares the seat's token, so the reclaim supersedes it (issue 19): the server
	// pushes a terminal SUPERSEDED error and closes the stale socket, so it stops instead of
	// lingering in limbo (its socket never dropped, so it would never reconnect on its own).
	env := expect(t, oldConn, eventError)
	if code := asString(t, payloadMap(t, env)["code"]); code != "SUPERSEDED" {
		t.Fatalf("error code = %q, want SUPERSEDED", code)
	}
}

func TestJoinSupersedesDuplicateTab(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	tabA, hostID := joinPlayer(t, srv, game.ID, "Mara")
	token := registry.Get(game.ID).playerByID(hostID).RejoinToken

	// Tab B opens the same join link; sharing localStorage it presents the same rejoin token and
	// reclaims the seat. The newest tab wins: Tab A is superseded and closed (issue 19).
	tabB := dialGame(t, srv, game.ID)
	expect(t, tabB, eventSnapshot)
	sendCommand(t, tabB, "join", joinCmd{Nickname: "Mara", RejoinToken: token})
	expect(t, tabB, eventWelcome)
	expect(t, tabB, eventPlayerJoined)

	env := expect(t, tabA, eventError)
	if code := asString(t, payloadMap(t, env)["code"]); code != "SUPERSEDED" {
		t.Fatalf("error code = %q, want SUPERSEDED", code)
	}

	// Opening the duplicate tab neither disconnects the seat nor starts a Host hand-off: the seat
	// stays live behind the surviving tab and the Host is unchanged.
	if connected, found := registry.PlayerConnected(game.ID, hostID); !found || !connected {
		t.Fatal("seat should stay connected behind the surviving tab")
	}
	if registry.Get(game.ID).HostID != hostID {
		t.Fatalf("host changed to %q, want %q (no hand-off on duplicate tab)", registry.Get(game.ID).HostID, hostID)
	}

	// Closing the superseded tab must not disconnect the live seat — it is no longer the owner.
	_ = tabA.Close()
	time.Sleep(50 * time.Millisecond)
	if connected, _ := registry.PlayerConnected(game.ID, hostID); !connected {
		t.Fatal("closing the superseded tab must not disconnect the live seat")
	}

	// Closing the surviving owner is a genuine disconnect: exactly one live socket per seat.
	_ = tabB.Close()
	waitDisconnected(t, registry, game.ID, hostID)
}

func TestRemovePlayerDropsSeatFromRoster(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, host, "addPlayer", addPlayerCmd{Nickname: "Theo"})
	theoID := asString(t, payloadMap(t, expect(t, host, eventWelcome))["playerId"])
	expect(t, host, eventPlayerJoined)

	remote, _ := joinPlayer(t, srv, game.ID, "Iris", host)

	sendCommand(t, host, "removePlayer", removePlayerCmd{PlayerID: theoID})
	drainAll(t, eventPlayerRemoved, host, remote)

	if registry.Get(game.ID).playerByID(theoID) != nil {
		t.Fatal("theo should be gone from roster")
	}
	if registry.Get(game.ID).playerByID(hostID) == nil {
		t.Fatal("host should remain")
	}
}

func TestRenamePlayerBroadcastsNewNickname(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, host, "addPlayer", addPlayerCmd{Nickname: "Theo"})
	theoID := asString(t, payloadMap(t, expect(t, host, eventWelcome))["playerId"])
	expect(t, host, eventPlayerJoined)

	remote, _ := joinPlayer(t, srv, game.ID, "Iris", host)

	sendCommand(t, host, "renamePlayer", renamePlayerCmd{PlayerID: theoID, Name: "  Theodore  "})
	renamed := drainAll(t, eventPlayerRenamed, host, remote)
	if got := asString(t, renamed["nickname"]); got != "Theodore" {
		t.Fatalf("playerRenamed nickname = %q, want trimmed %q", got, "Theodore")
	}
	if stored := registry.Get(game.ID).playerByID(theoID); stored.Nickname != "Theodore" {
		t.Fatalf("stored nickname = %q, want %q", stored.Nickname, "Theodore")
	}
}

func TestRenamePlayerRejectsRemoteSeat(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	_, remoteID := joinPlayer(t, srv, game.ID, "Iris", host)

	sendCommand(t, host, "renamePlayer", renamePlayerCmd{PlayerID: remoteID, Name: "Nope"})
	env := readEnvelope(t, host)
	if env.Type != eventError {
		t.Fatalf("message type = %q, want error", env.Type)
	}
	if code := asString(t, payloadMap(t, env)["code"]); code != errCodeNotYourSeat {
		t.Fatalf("error code = %q, want %q", code, errCodeNotYourSeat)
	}
}

func TestRemovePlayerRejectsHost(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, host, "addPlayer", addPlayerCmd{Nickname: "Theo"})
	expect(t, host, eventWelcome)
	expect(t, host, eventPlayerJoined)

	sendCommand(t, host, "removePlayer", removePlayerCmd{PlayerID: hostID})
	env := readEnvelope(t, host)
	if env.Type != eventError {
		t.Fatalf("message type = %q, want error", env.Type)
	}
	if code := asString(t, payloadMap(t, env)["code"]); code != "CANNOT_REMOVE_HOST" {
		t.Fatalf("error code = %q, want CANNOT_REMOVE_HOST", code)
	}
}

func TestHostKicksRemotePlayer(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, host, "addPlayer", addPlayerCmd{Nickname: "Theo"})
	theoID := asString(t, payloadMap(t, expect(t, host, eventWelcome))["playerId"])
	expect(t, host, eventPlayerJoined)

	remote, remoteID := joinPlayer(t, srv, game.ID, "Iris", host)

	sendCommand(t, host, "removePlayer", removePlayerCmd{PlayerID: remoteID})
	env := expect(t, remote, eventError)
	if code := asString(t, payloadMap(t, env)["code"]); code != "KICKED" {
		t.Fatalf("error code = %q, want KICKED", code)
	}
	drainAll(t, eventPlayerRemoved, host)

	if registry.Get(game.ID).playerByID(remoteID) != nil {
		t.Fatal("remote player should be gone from roster")
	}
	if registry.Get(game.ID).playerByID(hostID) == nil {
		t.Fatal("host should remain")
	}
	if registry.Get(game.ID).playerByID(theoID) == nil {
		t.Fatal("on-device guest should remain")
	}
}

func TestNonHostCannotKickRemotePlayer(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	_, remoteID := joinPlayer(t, srv, game.ID, "Iris", host)
	guest, _ := joinPlayer(t, srv, game.ID, "Jonas", host)

	sendCommand(t, guest, "removePlayer", removePlayerCmd{PlayerID: remoteID})
	env := readEnvelope(t, guest)
	if env.Type != eventError {
		t.Fatalf("message type = %q, want error", env.Type)
	}
	if code := asString(t, payloadMap(t, env)["code"]); code != errCodeNotYourSeat {
		t.Fatalf("error code = %q, want %q", code, errCodeNotYourSeat)
	}
}

func TestHostKicksOfflinePlayer(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	remote, remoteID := joinPlayer(t, srv, game.ID, "Iris", host)
	_ = remote.Close()
	waitDisconnected(t, registry, game.ID, remoteID)
	expect(t, host, eventPlayerDisconnected)

	sendCommand(t, host, "removePlayer", removePlayerCmd{PlayerID: remoteID})
	expect(t, host, eventPlayerRemoved)

	if registry.Get(game.ID).playerByID(remoteID) != nil {
		t.Fatal("offline player should be gone from roster")
	}
	if registry.Get(game.ID).playerByID(hostID) == nil {
		t.Fatal("host should remain")
	}
}

func TestHostKickPartialSharedDeviceKeepsConnection(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, host, "addPlayer", addPlayerCmd{Nickname: "Theo"})
	expect(t, host, eventWelcome)
	expect(t, host, eventPlayerJoined)

	remote, remoteID := joinPlayer(t, srv, game.ID, "Iris", host)
	sendCommand(t, remote, "addPlayer", addPlayerCmd{Nickname: "Priya"})
	priyaID := asString(t, payloadMap(t, expect(t, remote, eventWelcome))["playerId"])
	expect(t, remote, eventPlayerJoined)
	expect(t, host, eventPlayerJoined)

	sendCommand(t, host, "removePlayer", removePlayerCmd{PlayerID: priyaID})
	drainAll(t, eventPlayerRemoved, host, remote)

	if registry.Get(game.ID).playerByID(priyaID) != nil {
		t.Fatal("priya should be gone from roster")
	}
	if registry.Get(game.ID).playerByID(remoteID) == nil {
		t.Fatal("remote host seat should remain")
	}
	if registry.Get(game.ID).playerByID(hostID) == nil {
		t.Fatal("lobby host should remain")
	}

	// Remote connection still holds its own seat — no KICKED terminal.
	sendCommand(t, remote, "pickTeam", teamIDCmd{TeamID: registry.Get(game.ID).Teams[0].ID})
	expect(t, remote, eventPlayerTeamChanged)
}

func TestRemovePlayerRejectedAfterLock(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, host, "addPlayer", addPlayerCmd{Nickname: "Theo"})
	theoID := asString(t, payloadMap(t, expect(t, host, eventWelcome))["playerId"])
	expect(t, host, eventPlayerJoined)

	_, guestID := joinPlayer(t, srv, game.ID, "Iris", host)
	_, fourthID := joinPlayer(t, srv, game.ID, "Jonas", host)

	stored := registry.Get(game.ID)
	teamA, teamB := stored.Teams[0].ID, stored.Teams[1].ID
	for _, assign := range []assignTeamCmd{
		{PlayerID: hostID, TeamID: teamA},
		{PlayerID: theoID, TeamID: teamA},
		{PlayerID: guestID, TeamID: teamB},
		{PlayerID: fourthID, TeamID: teamB},
	} {
		sendCommand(t, host, "assignTeam", assign)
		expect(t, host, eventPlayerTeamChanged)
	}

	sendCommand(t, host, "lockRoster", struct{}{})
	expect(t, host, eventStageChanged)

	sendCommand(t, host, "removePlayer", removePlayerCmd{PlayerID: theoID})
	env := readEnvelope(t, host)
	if env.Type != eventError {
		t.Fatalf("message type = %q, want error", env.Type)
	}
	if code := asString(t, payloadMap(t, env)["code"]); code != "ROSTER_LOCKED" {
		t.Fatalf("error code = %q, want ROSTER_LOCKED", code)
	}
}

func TestRemovePlayerReassignsActiveSeat(t *testing.T) {
	t.Parallel()
	registry := withClock(time.Unix(1_700_000_000, 0))
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	defer srv.Close()

	game := mustCreate(t, registry)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, host, "addPlayer", addPlayerCmd{Nickname: "Theo"})
	theoID := asString(t, payloadMap(t, expect(t, host, eventWelcome))["playerId"])
	expect(t, host, eventPlayerJoined)

	sendCommand(t, host, "activatePlayer", activatePlayerCmd{PlayerID: theoID})
	expect(t, host, eventSnapshot)

	sendCommand(t, host, "removePlayer", removePlayerCmd{PlayerID: theoID})
	expect(t, host, eventPlayerRemoved)

	if registry.Get(game.ID).playerByID(theoID) != nil {
		t.Fatal("theo should be gone")
	}

	sendCommand(t, host, "activatePlayer", activatePlayerCmd{PlayerID: theoID})
	env := readEnvelope(t, host)
	if env.Type != eventError {
		t.Fatalf("activate removed seat: message type = %q, want error", env.Type)
	}
	if code := asString(t, payloadMap(t, env)["code"]); code != errCodeNotYourSeat {
		t.Fatalf("error code = %q, want %q", code, errCodeNotYourSeat)
	}

	sendCommand(t, host, "activatePlayer", activatePlayerCmd{PlayerID: hostID})
	expect(t, host, eventSnapshot)
}
