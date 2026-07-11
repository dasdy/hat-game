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

func TestWSSendsSnapshotOnConnect(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(testHandler(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := mustCreate(t, registry)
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

func TestWSJoinWelcomesAndBroadcastsRoster(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(testHandler(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := mustCreate(t, registry)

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
	srv := httptest.NewServer(testHandler(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := mustCreate(t, registry)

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
	srv := httptest.NewServer(testHandler(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := mustCreate(t, registry)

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

// TestWSReconnectRestoresSubmissionEntries pins issue 81: rejoining via the `join` path during
// Submission must immediately re-deliver the author's own Entries (MyEntries), not depend on a
// later sequence gap. The reconnecting client is the sole listener, so the per-Game seq counter
// was never created (restarts at 0) — the exact case where gap-detection can't rescue a stale
// baseline.
func TestWSReconnectRestoresSubmissionEntries(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(testHandler(registry, NewHub()))
	t.Cleanup(srv.Close)

	// Reach Submission at the registry level and fill one author's quota. lockedSubmission seats
	// four players and returns their rejoin tokens; the first is our reconnecting author.
	gameID, players := lockedSubmission(t, registry)
	author := players[0]
	quota := registry.Get(gameID).EntriesPerPlayer
	for i := range quota {
		submitEntryOK(t, registry, gameID, author.Player.ID, "word"+string(rune('A'+i)))
	}

	// A brand-new socket first receives the WS-open snapshot, taken before the seat is bound, so it
	// carries no author-private MyEntries.
	conn := dialGame(t, srv, gameID)
	connectSnap := payloadMap(t, expect(t, conn, eventSnapshot))
	if connectSnap["myEntries"] != nil {
		t.Fatalf("pre-join snapshot leaked myEntries = %v, want none", connectSnap["myEntries"])
	}

	// Rejoin with the author's token. After welcome + the roster broadcast, the fix delivers a
	// fresh author-scoped snapshot restoring all of the author's Entries — deterministically, with
	// no intervening gap event.
	sendCommand(t, conn, "join", joinCmd{Nickname: author.Player.Nickname, RejoinToken: author.Token})
	expect(t, conn, eventWelcome)
	expect(t, conn, eventPlayerJoined)
	rejoinSnap := payloadMap(t, expect(t, conn, eventSnapshot))
	entries, isArray := rejoinSnap["myEntries"].([]any)
	if !isArray || len(entries) != quota {
		t.Fatalf("rejoin snapshot myEntries = %v, want %d restored entries", rejoinSnap["myEntries"], quota)
	}
}

func TestWSHostTransfersAfterGrace(t *testing.T) {
	t.Parallel()
	dropped := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	registry := withClock(dropped)
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	t.Cleanup(srv.Close)

	game := mustCreate(t, registry)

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
	reaper.OnHostChanged(hub.events.HostChanged)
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
	srv := httptest.NewServer(testHandler(registry, hub))
	t.Cleanup(srv.Close)

	game := mustCreate(t, registry)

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
	reaper.OnHostChanged(hub.events.HostChanged)
	reaper.sweep()
	if registry.Get(game.ID).HostID != hostID {
		t.Fatalf("host = %q after fast reconnect, want retained %q", registry.Get(game.ID).HostID, hostID)
	}
}

func TestWSRequestSnapshotReturnsCurrentRoster(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(testHandler(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := mustCreate(t, registry)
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
	srv := httptest.NewServer(testHandler(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := mustCreate(t, registry)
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
	srv := httptest.NewServer(testHandler(NewRegistry(), NewHub()))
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

// TestWSOversizedFrameClosesConnectionWithoutPanic asserts the read-size limit (issue 56):
// a single frame above maxMessageSize trips SetReadLimit instead of forcing an unbounded
// allocation, the offending socket is closed, and its seat is released exactly like any other
// disconnect — while the rest of the process keeps serving.
func TestWSOversizedFrameClosesConnectionWithoutPanic(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(testHandler(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := mustCreate(t, registry)

	// A watcher stays connected to observe the held-seat drop and keep serving afterward.
	watcher := dialGame(t, srv, game.ID)
	expect(t, watcher, eventSnapshot)
	sendCommand(t, watcher, "join", joinCmd{Nickname: "Mara"})
	expect(t, watcher, eventWelcome)
	expect(t, watcher, eventPlayerJoined)

	victim := dialGame(t, srv, game.ID)
	expect(t, victim, eventSnapshot)
	sendCommand(t, victim, "join", joinCmd{Nickname: "Theo"})
	victimID := asString(t, payloadMap(t, expect(t, victim, eventWelcome))["playerId"])
	expect(t, watcher, eventPlayerJoined) // victim's join

	// One frame just past the limit. WriteMessage on the client side still ships it; the server
	// must reject it on read rather than buffering the whole thing.
	oversized := []byte(`{"type":"join","payload":"` + strings.Repeat("A", maxMessageSize) + `"}`)
	if err := victim.WriteMessage(websocket.TextMessage, oversized); err != nil {
		t.Fatalf("write oversized frame: %v", err)
	}

	// The seat is released like any disconnect (no leak): the watcher sees the held seat drop.
	if gone := payloadMap(t, expect(t, watcher, eventPlayerDisconnected)); gone["playerId"] != victimID {
		t.Fatalf("playerDisconnected id = %v, want %v", gone["playerId"], victimID)
	}
	if p := registry.Get(game.ID).playerByID(victimID); p == nil || p.Connected {
		t.Fatalf("victim seat = %+v, want a held disconnected seat", p)
	}

	// The process is healthy: the watcher still works and a fresh client still gets a snapshot.
	probe := dialGame(t, srv, game.ID)
	expect(t, probe, eventSnapshot)
}

// TestWSHandlerPanicTearsDownOneSocket asserts panic recovery in readPump (issue 57): a panic
// in a command handler is recovered, degrades exactly the one socket (seat released, process
// survives), and never crashes the server taking every live game with it. It injects a
// throwaway panicking handler; the test is non-parallel so the global map mutation is confined
// to the sequential phase, never racing other tests' handler lookups.
//
//nolint:paralleltest // mutates the package-global commandHandlers map; cannot run in parallel.
func TestWSHandlerPanicTearsDownOneSocket(t *testing.T) {
	const panicCmd = "__panic_test__"
	commandHandlers[panicCmd] = func(*Hub, *Registry, string, *wsConn, json.RawMessage) {
		panic("boom from a command handler")
	}
	t.Cleanup(func() { delete(commandHandlers, panicCmd) })

	registry := NewRegistry()
	srv := httptest.NewServer(testHandler(registry, NewHub()))
	t.Cleanup(srv.Close)

	game := mustCreate(t, registry)

	watcher := dialGame(t, srv, game.ID)
	expect(t, watcher, eventSnapshot)
	sendCommand(t, watcher, "join", joinCmd{Nickname: "Mara"})
	expect(t, watcher, eventWelcome)
	expect(t, watcher, eventPlayerJoined)

	victim := dialGame(t, srv, game.ID)
	expect(t, victim, eventSnapshot)
	sendCommand(t, victim, "join", joinCmd{Nickname: "Theo"})
	victimID := asString(t, payloadMap(t, expect(t, victim, eventWelcome))["playerId"])
	expect(t, watcher, eventPlayerJoined) // victim's join

	// The panicking command must be recovered, tearing down only the victim socket.
	sendCommand(t, victim, panicCmd, struct{}{})
	if gone := payloadMap(t, expect(t, watcher, eventPlayerDisconnected)); gone["playerId"] != victimID {
		t.Fatalf("playerDisconnected id = %v, want %v", gone["playerId"], victimID)
	}
	if p := registry.Get(game.ID).playerByID(victimID); p == nil || p.Connected {
		t.Fatalf("victim seat = %+v, want a held disconnected seat", p)
	}

	// Other connections and the process keep running.
	probe := dialGame(t, srv, game.ID)
	expect(t, probe, eventSnapshot)
}

func TestWSGameEndedPushedOnReap(t *testing.T) {
	t.Parallel()
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	registry := withClock(created)
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	t.Cleanup(srv.Close)

	game := mustCreate(t, registry)
	conn := dialGame(t, srv, game.ID)

	// Drain the initial snapshot.
	if env := readEnvelope(t, conn); env.Type != "snapshot" {
		t.Fatalf("first message type = %q, want snapshot", env.Type)
	}

	// Run a reaper sweep past the pre-play TTL with OnReap wired to the hub, exactly as
	// main.go wires it. The connected client must receive the terminal event.
	reaper := newReaperAt(registry, created.Add(preplayTTL+time.Second))
	reaper.OnReap(hub.events.GameEnded)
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
	srv := httptest.NewServer(testHandler(registry, hub))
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
	reaper.OnReap(hub.events.GameEnded)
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
