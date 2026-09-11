package hub

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/internal/testutil"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
	"github.com/gorilla/websocket"
)

const wsTestReadDeadline = 2 * time.Second

// codeNotHost is the wire error code returned when a non-host sends a host-only command (ADR 0007).
const codeNotHost = "NOT_HOST"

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
	if err := conn.SetReadDeadline(time.Now().Add(wsTestReadDeadline)); err != nil {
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
	t *testing.T, srv *httptest.Server, reg *registry.Registry,
) (string, map[string]*websocket.Conn, []*websocket.Conn) {
	t.Helper()
	game := testutil.MustCreate(t, reg)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	guest, guestID := joinPlayer(t, srv, game.ID, "Theo", host)
	other, otherID := joinPlayer(t, srv, game.ID, "Iris", host, guest)
	fourth, fourthID := joinPlayer(t, srv, game.ID, "Jonas", host, guest, other)
	conns := map[string]*websocket.Conn{hostID: host, guestID: guest, otherID: other, fourthID: fourth}
	all := []*websocket.Conn{host, guest, other, fourth}

	stored := reg.Get(game.ID)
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

// reachFFAPlayWS drives a 3-player Free-for-all Game over the wire into Play with one Entry
// submitted. It returns the Game ID, connections keyed by Player ID, and all connections.
func reachFFAPlayWS(
	t *testing.T, srv *httptest.Server, reg *registry.Registry,
) (string, map[string]*websocket.Conn, []*websocket.Conn) {
	t.Helper()
	game := testutil.MustCreate(t, reg)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	guest, guestID := joinPlayer(t, srv, game.ID, "Theo", host)
	other, otherID := joinPlayer(t, srv, game.ID, "Iris", host, guest)
	conns := map[string]*websocket.Conn{hostID: host, guestID: guest, otherID: other}
	all := []*websocket.Conn{host, guest, other}

	sendCommand(t, host, "setPlayFormat", setPlayFormatCmd{PlayFormat: domain.PlayFormatFreeForAll.String()})
	drainAll(t, eventSettingsChanged, all...)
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
// lone Entry guessed so the Hat empties and the Round boundary fires. It returns the
// turnRecapConfirmed payload (from a non-Describer's view) so callers can assert the boundary.
func wsGuessActiveTurn(
	t *testing.T, reg *registry.Registry, gameID string, conns map[string]*websocket.Conn, all []*websocket.Conn,
) map[string]any {
	t.Helper()
	describer := conns[reg.Get(gameID).DescriberID]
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
	drainAll(t, eventTurnRecap, all...)
	sendCommand(t, describer, "confirmTurnRecap", struct{}{})
	return drainAll(t, eventTurnRecapConfirmed, all...)
}

// assertWSRoundCarry asserts a confirmed Turn carried over to the next Round for the same unit
// (issue 75, ADR 0016): the payload advances to the given Round, opens no intermission, and the
// re-armed Turn is awaitingStart with leftover carryRemainingMs.
func assertWSRoundCarry(t *testing.T, round int, confirmed map[string]any) {
	t.Helper()
	if got, _ := confirmed["round"].(float64); int(got) != round {
		t.Fatalf("carry-over round = %v, want %d", confirmed["round"], round)
	}
	if _, leaked := confirmed["intermissionDeadline"]; leaked {
		t.Fatalf("carry-over must not carry an intermission deadline: %v", confirmed)
	}
	turn := asObject(t, confirmed["turn"])
	if turn["phase"] != domain.TurnPhaseAwaitingStart {
		t.Fatalf("carry-over turn phase = %v, want awaitingStart", turn["phase"])
	}
	if turn["carryRemainingMs"] == nil {
		t.Fatalf("carry-over turn missing carryRemainingMs: %v", turn)
	}
}

// assertSeatConnected asserts a seat's live connection flag through the lock-guarded accessor.
// Tests must not read Player.Connected off a Registry.Get Game: the server clears it from the
// read-pump goroutine when a socket drops (Registry.Disconnect, under the write lock), and a
// direct Game read has no happens-before against that write. Where the test has already awaited
// a playerDisconnected event the socket read orders the two, but relying on that is fragile —
// PlayerConnected takes the lock the writer holds, so the assertion is ordered by construction.
func assertSeatConnected(t *testing.T, reg *registry.Registry, gameID, playerID string, want bool) {
	t.Helper()
	connected, found := reg.PlayerConnected(gameID, playerID)
	if !found {
		t.Fatalf("seat %s = not found, want a held seat", playerID)
	}
	if connected != want {
		t.Fatalf("seat %s connected = %v, want %v", playerID, connected, want)
	}
}
