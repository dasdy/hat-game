package main

import (
	"net/http/httptest"
	"testing"

	"github.com/gorilla/websocket"
)

// startDrawingTurn drives the shared-registry WS Game into a live Round 2 Drawing Turn and returns
// the Describer's connection plus the watchers. The Round-2 advance is forced on the registry (the
// round loop is covered elsewhere); the Turn is started over the wire so the canvas is live.
func startDrawingTurn(
	t *testing.T, srv *httptest.Server, registry *Registry,
) (string, *websocket.Conn, []*websocket.Conn) {
	t.Helper()
	gameID, conns, all := reachPlayWS(t, srv, registry)
	game := registry.Get(gameID)
	game.Round2Mode = Round2ModeDrawing
	game.Round = drawingRound
	describer := conns[game.DescriberID]
	sendCommand(t, describer, "startTurn", struct{}{})
	drainAll(t, eventTurnStarted, all...)
	watchers := make([]*websocket.Conn, 0, len(all)-1)
	for _, c := range all {
		if c != describer {
			watchers = append(watchers, c)
		}
	}
	return gameID, describer, watchers
}

func assertRelayedStrokeStarted(t *testing.T, got map[string]any, wantX, wantY float64) {
	t.Helper()
	if got["id"] != "s1" {
		t.Fatalf("relayed stroke id = %v, want s1", got["id"])
	}
	if _, leaked := got["entry"]; leaked {
		t.Fatalf("stroke relay carried Entry text")
	}
	point, ok := got["point"].(map[string]any)
	if !ok {
		t.Fatalf("relayed strokeStarted missing point, got %v", got)
	}
	if point["x"] != wantX || point["y"] != wantY {
		t.Fatalf("relayed point = %v, want {%v, %v}", point, wantX, wantY)
	}
	if _, hasPoints := got["points"]; hasPoints {
		t.Fatalf("strokeStarted relay used buffer shape (points), want singular point")
	}
}

func TestDrawingStrokeRelayFanOut(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	defer srv.Close()
	gameID, describer, watchers := startDrawingTurn(t, srv, registry)

	point := strokePoint{X: 0.25, Y: 0.5}
	sendCommand(t, describer, "strokeStart", strokeStartCmd{ID: "s1", Color: "#ff5a5f", Width: 5, Point: point})
	for _, w := range watchers {
		got := payloadMap(t, expect(t, w, eventStrokeStarted))
		assertRelayedStrokeStarted(t, got, 0.25, 0.5)
	}

	sendCommand(t, describer, "strokePoints", strokePointsCmd{ID: "s1", Points: []strokePoint{{X: 0.3, Y: 0.6}}})
	drainAll(t, eventStrokePoints, watchers...)
	sendCommand(t, describer, "strokeEnd", strokeEndCmd{ID: "s1"})
	drainAll(t, eventStrokeEnded, watchers...)

	// The Describer's own canvas rendered the stroke locally, so it must never receive an echo.
	// Proving a negative: a follow-up requestSnapshot must be the very next thing the Describer
	// reads — no stroke event slipped ahead of it.
	sendCommand(t, describer, "requestSnapshot", struct{}{})
	if env := readEnvelope(t, describer); env.Type != eventSnapshot {
		t.Fatalf("Describer received %q before its snapshot — a stroke was echoed back", env.Type)
	}

	// The completed stroke is buffered for the in-hand Entry.
	if got := registry.Get(gameID).Strokes; len(got) != 1 {
		t.Fatalf("buffer = %d strokes, want 1", len(got))
	}

	// A client connecting mid-Entry rebuilds the canvas from the snapshot buffer.
	late := dialGame(t, srv, gameID)
	snap := payloadMap(t, expect(t, late, eventSnapshot))
	strokes, ok := snap["strokes"].([]any)
	if !ok || len(strokes) != 1 {
		t.Fatalf("late snapshot strokes = %v, want 1", snap["strokes"])
	}
}

func TestDrawingStrokeFromNonDescriberDropped(t *testing.T) {
	t.Parallel()
	registry := NewRegistry()
	srv := httptest.NewServer(newServer(registry, NewHub()))
	defer srv.Close()
	_, describer, watchers := startDrawingTurn(t, srv, registry)
	watcher := watchers[0]

	// A non-Describer's stroke must not relay. We prove it by sending a valid Describer stroke right
	// after: the watcher's first strokeStarted must be the Describer's, not the dropped one.
	badStart := strokeStartCmd{ID: "bad", Color: "#000", Width: 5, Point: strokePoint{X: 0.1, Y: 0.1}}
	goodStart := strokeStartCmd{ID: "good", Color: "#000", Width: 5, Point: strokePoint{X: 0.2, Y: 0.2}}
	sendCommand(t, watcher, "strokeStart", badStart)
	sendCommand(t, describer, "strokeStart", goodStart)

	got := payloadMap(t, expect(t, watchers[1], eventStrokeStarted))
	if got["id"] != "good" {
		t.Fatalf("first relayed stroke id = %v, want good (the non-Describer stroke leaked)", got["id"])
	}
}
