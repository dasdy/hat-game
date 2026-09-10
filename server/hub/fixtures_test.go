package hub

// Transport-level fixtures: an HTTP handler exposing just /ws, which is all a hub test dials.
// The Registry-level fixtures these tests build on live in server/internal/testutil, shared with
// main's tests. Before phase 3 both sets sat in server/fixtures_test.go alongside newServer;
// mounting the whole mux here would mean importing main, which is the wrong direction.

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/registry"
	"github.com/gorilla/websocket"
)

// testHandler serves /ws for one Registry and Hub, with an upgrader that accepts any Origin.
// Production wires main's *Security here (ADR 0013); a test needs only the handshake.
func testHandler(reg *registry.Registry, transport *Hub) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /ws", transport.HandleWS(reg, &websocket.Upgrader{
		CheckOrigin: func(*http.Request) bool { return true },
	}))
	return mux
}

// expireTurnsInto runs the registry's Turn expiry at now and fans each transition out through the
// hub -- the turn-ended half of what TurnClock.sweep does. The clock itself lives in main (ADR
// 0013), where turnclock_test.go covers the sweep-to-callback wiring; what a transport test needs
// is the broadcast that results, so it drives the same registry call directly.
func expireTurnsInto(reg *registry.Registry, transport *Hub, now time.Time) {
	for _, transition := range reg.ExpireTurns(now) {
		transport.Events().TurnRecap(transition)
	}
}

// sweepGraceInto finalizes lapsed Host grace windows at now and fans each hand-off out through
// the hub -- the host-transfer half of Reaper.sweep. The reaper lives in main (ADR 0013), where
// reaper_test.go covers the grace arithmetic and main_test.go covers the wiring; what a transport
// test needs is the broadcast that results.
func sweepGraceInto(reg *registry.Registry, transport *Hub, now time.Time) {
	for _, change := range reg.SweepGrace(now) {
		transport.Events().HostChanged(change)
	}
}

// reapInto removes a Game and pushes the terminal gameEnded to everyone watching it, which is
// what Reaper.sweep does once a TTL lapses. The TTLs themselves are main's (reaper_test.go);
// a transport test only cares that the terminal event reaches the socket and closes it.
func reapInto(reg *registry.Registry, transport *Hub, gameID string) {
	game := *reg.Get(gameID)
	reg.Delete(gameID)
	transport.Events().GameEnded(game)
}

// wireEnvelopePayload decodes an envelope taken straight off a connection's send channel, before
// writePump has marshalled it. The WS tests read payloads that already crossed a socket, so
// payloadMap suffices there; a Broadcaster test holds the Go value, and asserting on the JSON it
// becomes is what keeps those tests testing the wire rather than the struct.
func wireEnvelopePayload(t *testing.T, env envelope) map[string]any {
	t.Helper()
	raw, err := json.Marshal(env.Payload)
	if err != nil {
		t.Fatalf("marshal payload: %v", err)
	}
	var payload map[string]any
	if err := json.Unmarshal(raw, &payload); err != nil {
		t.Fatalf("unmarshal payload %s: %v", raw, err)
	}
	return payload
}

// turnEventOf asserts an envelope carries a Turn event body and returns it. The Describer's
// in-hand Entry overlay is applied at construction, so a test asserting on it wants the typed
// value rather than the marshalled form.
func turnEventOf(t *testing.T, env envelope) registry.TurnEventWire {
	t.Helper()
	payload, ok := env.Payload.(registry.TurnEventWire)
	if !ok {
		t.Fatalf("payload = %T, want registry.TurnEventWire", env.Payload)
	}
	return payload
}
