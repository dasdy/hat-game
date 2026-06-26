package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

// dialGame connects a WebSocket client to the /ws endpoint for the given game on a running
// test server. It registers cleanup and fails the test on a dial error.
func dialGame(t *testing.T, srv *httptest.Server, gameID string) *websocket.Conn {
	t.Helper()
	url := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws?game=" + gameID
	conn, resp, err := websocket.DefaultDialer.Dial(url, nil)
	if err != nil {
		t.Fatalf("dial %s: %v", url, err)
	}
	defer func() { _ = resp.Body.Close() }()
	t.Cleanup(func() { _ = conn.Close() })
	return conn
}

// joinPlayer dials a new connection, joins with nick, and drains the playerJoined
// broadcast on the new connection plus every already-connected observer.
func joinPlayer(
	t *testing.T, srv *httptest.Server, gameID, nick string, observers ...*websocket.Conn,
) (*websocket.Conn, string) {
	t.Helper()
	conn := dialGame(t, srv, gameID)
	expect(t, conn, eventSnapshot)
	sendCommand(t, conn, "join", joinCmd{Nickname: nick})
	id := asString(t, payloadMap(t, expect(t, conn, eventWelcome))["playerId"])
	expect(t, conn, eventPlayerJoined)
	for _, obs := range observers {
		expect(t, obs, eventPlayerJoined)
	}
	return conn, id
}

// readEnvelope reads one server message within a deadline.
func readEnvelope(t *testing.T, conn *websocket.Conn) envelope {
	t.Helper()
	if err := conn.SetReadDeadline(time.Now().Add(2 * time.Second)); err != nil {
		t.Fatalf("set read deadline: %v", err)
	}
	var env envelope
	if err := conn.ReadJSON(&env); err != nil {
		t.Fatalf("read envelope: %v", err)
	}
	return env
}

// asString asserts a decoded JSON value is a string and returns it.
func asString(t *testing.T, value any) string {
	t.Helper()
	text, ok := value.(string)
	if !ok {
		t.Fatalf("value = %T, want string", value)
	}
	return text
}

func TestWSSendsSnapshotOnConnect(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()
	conn := dialGame(t, srv, game.ID)

	payload := payloadMap(t, expect(t, conn, eventSnapshot))
	if payload["id"] != game.ID {
		t.Fatalf("snapshot id = %v, want %s", payload["id"], game.ID)
	}
	if payload["stage"] != StageConfiguration.String() {
		t.Fatalf("snapshot stage = %v, want %s", payload["stage"], StageConfiguration)
	}
	players, isArray := payload["players"].([]any)
	if !isArray || len(players) != 0 {
		t.Fatalf("snapshot players = %v, want an empty array", payload["players"])
	}
}

// sendCommand writes a client command frame to the connection.
func sendCommand(t *testing.T, conn *websocket.Conn, cmdType string, payload any) {
	t.Helper()
	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal payload: %v", err)
	}
	if err := conn.WriteJSON(command{Type: cmdType, Payload: raw}); err != nil {
		t.Fatalf("write %s command: %v", cmdType, err)
	}
}

// expect reads one envelope and asserts its type, returning it for further inspection.
func expect(t *testing.T, conn *websocket.Conn, wantType string) envelope {
	t.Helper()
	env := readEnvelope(t, conn)
	if env.Type != wantType {
		t.Fatalf("message type = %q, want %q", env.Type, wantType)
	}
	return env
}

// asObject asserts a decoded JSON value is an object and returns it.
func asObject(t *testing.T, value any) map[string]any {
	t.Helper()
	object, isObject := value.(map[string]any)
	if !isObject {
		t.Fatalf("value = %T, want object", value)
	}
	return object
}

// payloadMap asserts an envelope payload is a JSON object and returns it.
func payloadMap(t *testing.T, env envelope) map[string]any {
	t.Helper()
	return asObject(t, env.Payload)
}

func TestWSJoinWelcomesAndBroadcastsRoster(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()

	// First client joins: drains its snapshot, then receives a private welcome (with a rejoin
	// token) and the broadcast playerJoined.
	host := dialGame(t, srv, game.ID)
	expect(t, host, eventSnapshot)
	sendCommand(t, host, "join", joinCmd{Nickname: "Mara"})

	welcome := payloadMap(t, expect(t, host, eventWelcome))
	if welcome["playerId"] == "" || welcome["rejoinToken"] == "" {
		t.Fatalf("welcome missing identity/token: %v", welcome)
	}
	if joined := expect(t, host, eventPlayerJoined); joined.Seq == 0 {
		t.Fatalf("playerJoined seq = 0, want > 0")
	}

	// A second client already in the lobby sees the next join as a live roster delta.
	guest := dialGame(t, srv, game.ID)
	expect(t, guest, eventSnapshot)
	sendCommand(t, guest, "join", joinCmd{Nickname: "Theo"})

	// host receives guest's playerJoined (the guest's own welcome stays on the guest socket).
	guestPlayer := asObject(t, payloadMap(t, expect(t, host, eventPlayerJoined))["player"])
	if guestPlayer["nickname"] != "Theo" || guestPlayer["isHost"] != false {
		t.Fatalf("guest roster entry = %v, want non-host Theo", guestPlayer)
	}
}

func TestWSDisconnectHoldsSeat(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()

	host := dialGame(t, srv, game.ID)
	expect(t, host, eventSnapshot)
	sendCommand(t, host, "join", joinCmd{Nickname: "Mara"})
	expect(t, host, eventWelcome)
	expect(t, host, eventPlayerJoined)

	guest := dialGame(t, srv, game.ID)
	expect(t, guest, eventSnapshot)
	sendCommand(t, guest, "join", joinCmd{Nickname: "Theo"})
	guestID := asString(t, payloadMap(t, expect(t, guest, eventWelcome))["playerId"])
	expect(t, host, eventPlayerJoined) // guest's playerJoined

	// The guest drops; the host sees a playerDisconnected naming the held seat, and the seat
	// stays in the roster (held, not removed).
	if err := guest.Close(); err != nil {
		t.Fatalf("close guest: %v", err)
	}
	if gone := payloadMap(t, expect(t, host, eventPlayerDisconnected)); gone["playerId"] != guestID {
		t.Fatalf("playerDisconnected id = %v, want %v", gone["playerId"], guestID)
	}
	stored := registry.Get(game.ID)
	if p := stored.playerByID(guestID); p == nil || p.Connected {
		t.Fatalf("guest seat = %+v, want a held disconnected seat", p)
	}
}

func TestWSReconnectRestoresSeat(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()

	host := dialGame(t, srv, game.ID)
	expect(t, host, eventSnapshot)
	sendCommand(t, host, "join", joinCmd{Nickname: "Mara"})
	welcome := payloadMap(t, expect(t, host, eventWelcome))
	hostID := asString(t, welcome["playerId"])
	token := asString(t, welcome["rejoinToken"])
	expect(t, host, eventPlayerJoined)

	// A watcher stays connected so it can observe the host's drop and return.
	watcher := dialGame(t, srv, game.ID)
	expect(t, watcher, eventSnapshot)
	sendCommand(t, watcher, "join", joinCmd{Nickname: "Theo"})
	expect(t, watcher, eventWelcome)
	expect(t, watcher, eventPlayerJoined) // own join
	expect(t, host, eventPlayerJoined)    // watcher's join

	// Host drops; the watcher sees the held seat go disconnected.
	if err := host.Close(); err != nil {
		t.Fatalf("close host: %v", err)
	}
	expect(t, watcher, eventPlayerDisconnected)

	// Host reconnects on a fresh socket presenting the rejoin token: same id, still Host, and
	// the watcher sees it come back via a playerJoined upsert carrying connected=true.
	rejoined := dialGame(t, srv, game.ID)
	expect(t, rejoined, eventSnapshot)
	sendCommand(t, rejoined, "join", joinCmd{Nickname: "Mara", RejoinToken: token})
	back := payloadMap(t, expect(t, rejoined, eventWelcome))
	if back["playerId"] != hostID {
		t.Fatalf("reconnect playerId = %v, want the held seat %v", back["playerId"], hostID)
	}
	reAdded := asObject(t, payloadMap(t, expect(t, watcher, eventPlayerJoined))["player"])
	if reAdded["id"] != hostID || reAdded["connected"] != true || reAdded["isHost"] != true {
		t.Fatalf("reconnected roster entry = %v, want connected host %v", reAdded, hostID)
	}
}

func TestWSHostTransfersAfterGrace(t *testing.T) {
	t.Parallel()
	dropped := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	registry := withClock(dropped)
	hub := NewHub()
	srv := httptest.NewServer(newServer(registry, hub))
	t.Cleanup(srv.Close)

	game := registry.Create()

	host := dialGame(t, srv, game.ID)
	expect(t, host, eventSnapshot)
	sendCommand(t, host, "join", joinCmd{Nickname: "Mara"})
	expect(t, host, eventWelcome)
	expect(t, host, eventPlayerJoined)

	guest := dialGame(t, srv, game.ID)
	expect(t, guest, eventSnapshot)
	sendCommand(t, guest, "join", joinCmd{Nickname: "Theo"})
	guestID := asString(t, payloadMap(t, expect(t, guest, eventWelcome))["playerId"])
	expect(t, guest, eventPlayerJoined) // own join
	expect(t, host, eventPlayerJoined)  // guest's join

	// Host drops; the guest sees the disconnect (and this synchronizes the Disconnect stamp at
	// the registry's pinned clock before we sweep).
	if err := host.Close(); err != nil {
		t.Fatalf("close host: %v", err)
	}
	expect(t, guest, eventPlayerDisconnected)

	// A reaper sweep past the grace window, wired exactly as main.go does, finalizes the
	// hand-off and pushes hostChanged to the remaining client.
	reaper := newReaperAt(registry, dropped.Add(graceWindow+time.Second))
	reaper.OnHostChanged(hub.HostChanged)
	reaper.sweep()
	if changed := payloadMap(t, expect(t, guest, eventHostChanged)); changed["hostId"] != guestID {
		t.Fatalf("hostChanged hostId = %v, want %v", changed["hostId"], guestID)
	}
}

func TestWSHostRetainedOnFastReconnect(t *testing.T) {
	t.Parallel()
	dropped := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	registry := withClock(dropped)
	hub := NewHub()
	srv := httptest.NewServer(newServer(registry, hub))
	t.Cleanup(srv.Close)

	game := registry.Create()

	host := dialGame(t, srv, game.ID)
	expect(t, host, eventSnapshot)
	sendCommand(t, host, "join", joinCmd{Nickname: "Mara"})
	welcome := payloadMap(t, expect(t, host, eventWelcome))
	hostID := asString(t, welcome["playerId"])
	token := asString(t, welcome["rejoinToken"])
	expect(t, host, eventPlayerJoined)

	guest := dialGame(t, srv, game.ID)
	expect(t, guest, eventSnapshot)
	sendCommand(t, guest, "join", joinCmd{Nickname: "Theo"})
	expect(t, guest, eventWelcome)
	expect(t, guest, eventPlayerJoined) // own join
	expect(t, host, eventPlayerJoined)  // guest's join

	// Host drops, then reconnects with its token before any sweep.
	if err := host.Close(); err != nil {
		t.Fatalf("close host: %v", err)
	}
	expect(t, guest, eventPlayerDisconnected)

	rejoined := dialGame(t, srv, game.ID)
	expect(t, rejoined, eventSnapshot)
	sendCommand(t, rejoined, "join", joinCmd{Nickname: "Mara", RejoinToken: token})
	expect(t, rejoined, eventWelcome)
	expect(t, rejoined, eventPlayerJoined)
	expect(t, guest, eventPlayerJoined) // host's return, observed by guest

	// Now a sweep past the grace window finds the Host connected again — no transfer.
	reaper := newReaperAt(registry, dropped.Add(graceWindow+time.Second))
	reaper.OnHostChanged(hub.HostChanged)
	reaper.sweep()
	if registry.Get(game.ID).HostID != hostID {
		t.Fatalf("host = %q after fast reconnect, want retained %q", registry.Get(game.ID).HostID, hostID)
	}
}

func TestWSRequestSnapshotReturnsCurrentRoster(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()
	conn := dialGame(t, srv, game.ID)
	expect(t, conn, eventSnapshot)
	sendCommand(t, conn, "join", joinCmd{Nickname: "Mara"})
	expect(t, conn, eventWelcome)
	joined := expect(t, conn, eventPlayerJoined)

	// A resnapshot (the gap-recovery path) reflects the roster at the current high-water seq.
	sendCommand(t, conn, "requestSnapshot", struct{}{})
	snap := expect(t, conn, eventSnapshot)
	if snap.Seq != joined.Seq {
		t.Fatalf("resnapshot seq = %d, want current high-water %d", snap.Seq, joined.Seq)
	}
	players, isArray := payloadMap(t, snap)["players"].([]any)
	if !isArray || len(players) != 1 {
		t.Fatalf("resnapshot players = %v, want 1", payloadMap(t, snap)["players"])
	}
}

func TestWSRejectsOutOfStageJoin(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()
	registry.Get(game.ID).Stage = StagePlay

	conn := dialGame(t, srv, game.ID)
	expect(t, conn, eventSnapshot)
	sendCommand(t, conn, "join", joinCmd{Nickname: "Mara"})

	if payload := payloadMap(t, expect(t, conn, eventError)); payload["code"] != "WRONG_STAGE" {
		t.Fatalf("error code = %v, want WRONG_STAGE", payload["code"])
	}
}

func TestWSUnknownGameRejected(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(newServer(NewRegistry(), NewHub()))
	t.Cleanup(srv.Close)

	url := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws?game=nope"
	_, resp, err := websocket.DefaultDialer.Dial(url, nil)
	if err == nil {
		t.Fatalf("dial succeeded for unknown game, want failure")
	}
	if resp == nil || resp.StatusCode != http.StatusNotFound {
		t.Fatalf("status = %v, want %d", resp, http.StatusNotFound)
	}
	defer func() { _ = resp.Body.Close() }()
}

func TestWSGameEndedPushedOnReap(t *testing.T) {
	t.Parallel()
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	registry := withClock(created)
	hub := NewHub()
	srv := httptest.NewServer(newServer(registry, hub))
	t.Cleanup(srv.Close)

	game := registry.Create()
	conn := dialGame(t, srv, game.ID)

	// Drain the initial snapshot.
	if env := readEnvelope(t, conn); env.Type != "snapshot" {
		t.Fatalf("first message type = %q, want snapshot", env.Type)
	}

	// Run a reaper sweep past the pre-play TTL with OnReap wired to the hub, exactly as
	// main.go wires it. The connected client must receive the terminal event.
	reaper := newReaperAt(registry, created.Add(preplayTTL+time.Second))
	reaper.OnReap(hub.GameEnded)
	if n := reaper.sweep(); n != 1 {
		t.Fatalf("reaped %d, want 1", n)
	}

	env := readEnvelope(t, conn)
	if env.Type != "gameEnded" {
		t.Fatalf("message type = %q, want gameEnded", env.Type)
	}
	if env.Seq == 0 {
		t.Fatalf("gameEnded seq = 0, want a monotonic value > 0")
	}
}

func TestWSGameEndedPushedOnPlayReap(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	registry := withClock(now)
	hub := NewHub()
	srv := httptest.NewServer(newServer(registry, hub))
	t.Cleanup(srv.Close)

	gameID, players, teamA, teamB := reachPlay(t, registry, "Marie Curie", "Rubber duck")
	_ = players
	_ = teamA
	_ = teamB
	conn := dialGame(t, srv, gameID)

	snap := readEnvelope(t, conn)
	if snap.Type != "snapshot" {
		t.Fatalf("first message type = %q, want snapshot", snap.Type)
	}
	if stage := payloadMap(t, snap)["stage"]; stage != StagePlay.String() {
		t.Fatalf("snapshot stage = %v, want %s", stage, StagePlay.String())
	}

	progressAt := registry.Get(gameID).LastProgressAt
	reaper := newReaperAt(registry, progressAt.Add(noProgressTTL+time.Second))
	reaper.OnReap(hub.GameEnded)
	if n := reaper.sweep(); n != 1 {
		t.Fatalf("reaped %d, want 1", n)
	}

	env := readEnvelope(t, conn)
	if env.Type != "gameEnded" {
		t.Fatalf("message type = %q, want gameEnded", env.Type)
	}
	if env.Seq == 0 {
		t.Fatalf("gameEnded seq = 0, want a monotonic value > 0")
	}
}

func TestWSSnapshotIncludesTeams(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()
	conn := dialGame(t, srv, game.ID)
	payload := payloadMap(t, expect(t, conn, eventSnapshot))
	teams, isArray := payload["teams"].([]any)
	if !isArray || len(teams) != 2 {
		t.Fatalf("snapshot teams = %v, want 2 teams", payload["teams"])
	}
	if payload["hostId"] != "" {
		t.Fatalf("snapshot hostId = %v, want empty before join", payload["hostId"])
	}
}

func TestWSPickTeamBroadcast(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()
	host := dialGame(t, srv, game.ID)
	expect(t, host, eventSnapshot)
	sendCommand(t, host, "join", joinCmd{Nickname: "Mara"})
	expect(t, host, eventWelcome)
	expect(t, host, eventPlayerJoined)

	guest := dialGame(t, srv, game.ID)
	expect(t, guest, eventSnapshot)
	sendCommand(t, guest, "join", joinCmd{Nickname: "Theo"})
	guestID := asString(t, payloadMap(t, expect(t, guest, eventWelcome))["playerId"])
	expect(t, guest, eventPlayerJoined)
	expect(t, host, eventPlayerJoined)

	teamID := game.Teams[0].ID
	sendCommand(t, guest, "pickTeam", teamIDCmd{TeamID: teamID})
	changed := payloadMap(t, expect(t, host, eventPlayerTeamChanged))
	if changed["playerId"] != guestID || changed["teamId"] != teamID {
		t.Fatalf("playerTeamChanged = %v, want player %v team %v", changed, guestID, teamID)
	}
}

func TestWSAssignTeamRequiresHost(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()
	host := dialGame(t, srv, game.ID)
	expect(t, host, eventSnapshot)
	sendCommand(t, host, "join", joinCmd{Nickname: "Mara"})
	expect(t, host, eventWelcome)
	expect(t, host, eventPlayerJoined)

	guest := dialGame(t, srv, game.ID)
	expect(t, guest, eventSnapshot)
	sendCommand(t, guest, "join", joinCmd{Nickname: "Theo"})
	guestID := asString(t, payloadMap(t, expect(t, guest, eventWelcome))["playerId"])
	expect(t, guest, eventPlayerJoined)
	expect(t, host, eventPlayerJoined)

	sendCommand(t, guest, "assignTeam", assignTeamCmd{PlayerID: guestID, TeamID: game.Teams[0].ID})
	if payload := payloadMap(t, expect(t, guest, eventError)); payload["code"] != "NOT_HOST" {
		t.Fatalf("error code = %v, want NOT_HOST", payload["code"])
	}
}

func TestWSLockRosterAdvancesStage(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	guest, guestID := joinPlayer(t, srv, game.ID, "Theo", host)
	_, thirdID := joinPlayer(t, srv, game.ID, "Iris", host, guest)
	_, fourthID := joinPlayer(t, srv, game.ID, "Jonas", host, guest)

	stored := registry.Get(game.ID)
	teamA, teamB := stored.Teams[0].ID, stored.Teams[1].ID
	for _, assign := range []assignTeamCmd{
		{PlayerID: hostID, TeamID: teamA},
		{PlayerID: guestID, TeamID: teamA},
		{PlayerID: thirdID, TeamID: teamB},
		{PlayerID: fourthID, TeamID: teamB},
	} {
		sendCommand(t, host, "assignTeam", assign)
		expect(t, host, eventPlayerTeamChanged)
		expect(t, guest, eventPlayerTeamChanged)
	}

	sendCommand(t, host, "lockRoster", struct{}{})
	changed := payloadMap(t, expect(t, host, eventStageChanged))
	if changed["stage"] != StageSubmission.String() {
		t.Fatalf("stageChanged = %v, want %s", changed, StageSubmission)
	}
	// The Entry quota rides the stage delta so clients never flash a 0-entry writer view while
	// they wait for the follow-up snapshot.
	if quota, ok := changed["entriesPerPlayer"].(float64); !ok || int(quota) != defaultEntriesPerPlayer {
		t.Fatalf("stageChanged entriesPerPlayer = %v, want %d", changed["entriesPerPlayer"], defaultEntriesPerPlayer)
	}
	expect(t, guest, eventStageChanged)
}

// TestWSTurnStartedScopesEntryToDescriber is the protocol-level proof of the Entry-secrecy
// invariant (ADR 0002): when the Describer taps Start, only the Describer's turnStarted event
// carries the Entry text; a guesser/watcher on the same Game receives the Turn without it.
func TestWSTurnStartedScopesEntryToDescriber(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := registry.Create()
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	guest, guestID := joinPlayer(t, srv, game.ID, "Theo", host)
	other, otherID := joinPlayer(t, srv, game.ID, "Iris", host, guest)
	_, fourthID := joinPlayer(t, srv, game.ID, "Jonas", host, guest, other)

	stored := registry.Get(game.ID)
	teamA, teamB := stored.Teams[0].ID, stored.Teams[1].ID
	// hostID + guestID describe-team A so the Describer (host) and a guesser (guest) share a Team;
	// otherID/fourthID watch from Team B.
	for _, assign := range []assignTeamCmd{
		{PlayerID: hostID, TeamID: teamA},
		{PlayerID: guestID, TeamID: teamA},
		{PlayerID: otherID, TeamID: teamB},
		{PlayerID: fourthID, TeamID: teamB},
	} {
		sendCommand(t, host, "assignTeam", assign)
		expect(t, host, eventPlayerTeamChanged)
		expect(t, guest, eventPlayerTeamChanged)
		expect(t, other, eventPlayerTeamChanged)
	}

	// Lock the roster into Submission, then seed one Entry and start Play; everyone drains each
	// stage delta in turn.
	sendCommand(t, host, "lockRoster", struct{}{})
	expect(t, host, eventStageChanged)
	expect(t, guest, eventStageChanged)
	expect(t, other, eventStageChanged)

	sendCommand(t, host, "submitEntry", submitEntryCmd{Text: "Marie Curie"})
	expect(t, host, eventEntrySubmitted)
	expect(t, guest, eventEntrySubmitted)
	expect(t, other, eventEntrySubmitted)
	sendCommand(t, host, "startPlay", struct{}{})
	expect(t, host, eventStageChanged)
	expect(t, guest, eventStageChanged)
	expect(t, other, eventStageChanged)

	// The host is the opening Describer; tapping Start reveals the Entry to the host alone.
	sendCommand(t, host, "startTurn", struct{}{})
	describerTurn := asObject(t, payloadMap(t, expect(t, host, eventTurnStarted))["turn"])
	if describerTurn["entry"] == nil {
		t.Fatalf("describer turnStarted missing the Entry: %v", describerTurn)
	}
	entry := asObject(t, describerTurn["entry"])
	if entry["text"] != "Marie Curie" {
		t.Fatalf("describer Entry text = %v, want Marie Curie", entry["text"])
	}

	// The guesser and watcher must receive the Turn without the Entry — the hard invariant.
	for _, observer := range []*websocket.Conn{guest, other} {
		turn := asObject(t, payloadMap(t, expect(t, observer, eventTurnStarted))["turn"])
		if _, leaked := turn["entry"]; leaked {
			t.Fatalf("Entry leaked to a non-describer: %v", turn)
		}
	}
}

// drainAll reads one event of wantType from every connection, returning the payload seen by the
// last one (every connection sees the same broadcast body, modulo Describer-private scoping).
func drainAll(t *testing.T, wantType string, conns ...*websocket.Conn) map[string]any {
	t.Helper()
	var last map[string]any
	for _, conn := range conns {
		last = payloadMap(t, expect(t, conn, wantType))
	}
	return last
}

// reachPlayWS drives a 4-player, 2-team Game over the wire from creation into Play with a single
// Entry submitted, returning the connections keyed by Player ID and a slice of all of them. It
// keeps the round-loop tests focused on the Play flow rather than the lobby boilerplate.
func reachPlayWS(
	t *testing.T, srv *httptest.Server, registry *Registry,
) (string, map[string]*websocket.Conn, []*websocket.Conn) {
	t.Helper()
	game := registry.Create()
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	guest, guestID := joinPlayer(t, srv, game.ID, "Theo", host)
	other, otherID := joinPlayer(t, srv, game.ID, "Iris", host, guest)
	fourth, fourthID := joinPlayer(t, srv, game.ID, "Jonas", host, guest, other)
	conns := map[string]*websocket.Conn{hostID: host, guestID: guest, otherID: other, fourthID: fourth}
	all := []*websocket.Conn{host, guest, other, fourth}

	stored := registry.Get(game.ID)
	teamA, teamB := stored.Teams[0].ID, stored.Teams[1].ID
	for _, assign := range []assignTeamCmd{
		{PlayerID: hostID, TeamID: teamA},
		{PlayerID: guestID, TeamID: teamA},
		{PlayerID: otherID, TeamID: teamB},
		{PlayerID: fourthID, TeamID: teamB},
	} {
		sendCommand(t, host, "assignTeam", assign)
		drainAll(t, eventPlayerTeamChanged, all...)
	}

	sendCommand(t, host, "lockRoster", struct{}{})
	drainAll(t, eventStageChanged, all...)
	sendCommand(t, host, "submitEntry", submitEntryCmd{Text: "Marie Curie"})
	drainAll(t, eventEntrySubmitted, all...)
	sendCommand(t, host, "startPlay", struct{}{})
	drainAll(t, eventStageChanged, all...)
	return game.ID, conns, all
}

// wsGuessActiveTurn plays the active Describer's single-Entry Turn over the wire: it starts the
// Turn (asserting the Entry reaches the Describer alone — the secrecy invariant), then marks the
// lone Entry guessed so the Hat empties and the Round boundary fires.
func wsGuessActiveTurn(
	t *testing.T, registry *Registry, gameID string, conns map[string]*websocket.Conn, all []*websocket.Conn,
) {
	t.Helper()
	describer := conns[registry.Get(gameID).DescriberID]
	sendCommand(t, describer, "startTurn", struct{}{})
	dturn := asObject(t, drainAll(t, eventTurnStarted, describer)["turn"])
	if dturn["entry"] == nil {
		t.Fatalf("describer turnStarted missing the Entry")
	}
	for _, conn := range all {
		if conn == describer {
			continue
		}
		turn := asObject(t, payloadMap(t, expect(t, conn, eventTurnStarted))["turn"])
		if _, leaked := turn["entry"]; leaked {
			t.Fatalf("Entry leaked to a non-describer")
		}
	}
	sendCommand(t, describer, "gotIt", struct{}{})
}

// TestWSPlaysThroughRoundsToFinished is the protocol-level proof of the full Issue-06 loop: a Game
// with one Entry per Round plays straight through, the server clock auto-advances each scoreboard
// intermission (roundEnded → roundStarted), and Round 3 lands on a Finished stage carrying the
// final scoreboard. The Entry never leaks to a non-Describer along the way.
//
//nolint:cyclop // one end-to-end scenario walks every Round boundary and the finish over the wire
func TestWSPlaysThroughRoundsToFinished(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	registry := withClock(now)
	hub := NewHub()
	srv := httptest.NewServer(newServer(registry, hub))
	t.Cleanup(srv.Close)

	gameID, conns, all := reachPlayWS(t, srv, registry)

	clock := newTurnClockAt(registry, now.Add(intermissionDuration+time.Second))
	clock.OnRoundStarted(hub.RoundStarted)

	// Rounds 1 and 2 each end with a scoreboard intermission the clock auto-advances.
	for round := 1; round <= 2; round++ {
		wsGuessActiveTurn(t, registry, gameID, conns, all)
		ended := drainAll(t, eventRoundEnded, all...)
		if got, _ := ended["round"].(float64); int(got) != round {
			t.Fatalf("roundEnded round = %v, want %d", ended["round"], round)
		}
		if dl, _ := ended["intermissionDeadline"].(float64); dl == 0 {
			t.Fatalf("round %d: roundEnded carried no intermission deadline", round)
		}
		if _, leaked := ended["entry"]; leaked {
			t.Fatalf("round %d: roundEnded leaked an Entry", round)
		}

		clock.sweep() // intermission lapses; the next Round auto-advances
		started := drainAll(t, eventRoundStarted, all...)
		if got, _ := started["round"].(float64); int(got) != round+1 {
			t.Fatalf("roundStarted round = %v, want %d", started["round"], round+1)
		}
	}

	// Round 3: the final Entry ends the Game with no trailing intermission.
	wsGuessActiveTurn(t, registry, gameID, conns, all)
	finished := drainAll(t, eventStageChanged, all...)
	if finished["stage"] != StageFinished.String() {
		t.Fatalf("final stageChanged stage = %v, want finished", finished["stage"])
	}
	board := asObject(t, finished["scoreboard"])
	winners, ok := board["winners"].([]any)
	if !ok || len(winners) == 0 {
		t.Fatalf("scoreboard winners = %v, want at least one", board["winners"])
	}
	perRound, ok := board["perRound"].([]any)
	if !ok || len(perRound) != 3 {
		t.Fatalf("scoreboard perRound = %v, want 3 Rounds", board["perRound"])
	}
}
