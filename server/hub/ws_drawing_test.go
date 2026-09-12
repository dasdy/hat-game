package hub

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
	"github.com/gorilla/websocket"
)

// startDrawingTurn drives the shared-registry WS Game into a live Round 2 Drawing Turn and returns
// the Describer's connection plus the watchers. The Round-2 advance is forced on the registry (the
// round loop is covered elsewhere); the Turn is started over the wire so the canvas is live.
func startDrawingTurn(
	t *testing.T, srv *httptest.Server, reg *registry.Registry,
) (string, *websocket.Conn, []*websocket.Conn) {
	t.Helper()
	gameID, conns, all := reachPlayWS(t, srv, reg)
	game := reg.Get(gameID)
	game.Round2Mode = domain.Round2ModeDrawing
	game.Round = domain.DrawingRound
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

// startFFADrawingTurn drives a three-player Free-for-all Game into a live Round 2 Drawing Turn.
func startFFADrawingTurn(
	t *testing.T, srv *httptest.Server, reg *registry.Registry,
) (string, *websocket.Conn, []*websocket.Conn) {
	t.Helper()
	gameID, conns, all := reachFFAPlayWS(t, srv, reg)
	stored := reg.Get(gameID)
	stored.Round2Mode = domain.Round2ModeDrawing
	stored.Round = domain.DrawingRound
	describer := conns[stored.DescriberID]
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
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	defer srv.Close()
	gameID, describer, watchers := startDrawingTurn(t, srv, reg)

	point := registry.StrokePointWire{X: 0.25, Y: 0.5}
	sendCommand(t, describer, "strokeStart", strokeStartCmd{ID: "s1", Color: "#ff5a5f", Width: 5, Point: point})
	for _, w := range watchers {
		got := payloadMap(t, expect(t, w, eventStrokeStarted))
		assertRelayedStrokeStarted(t, got, 0.25, 0.5)
	}

	sendCommand(t, describer, "strokePoints", strokePointsCmd{
		ID: "s1", Points: []registry.StrokePointWire{{X: 0.3, Y: 0.6}},
	})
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
	if got := reg.Get(gameID).Strokes; len(got) != 1 {
		t.Fatalf("buffer = %d strokes, want 1", len(got))
	}

	// A client connecting mid-Entry rebuilds the canvas from the snapshot buffer.
	late := dialGame(t, srv, gameID)
	snap := payloadMap(t, expect(t, late, eventSnapshot))
	strokes, ok := snap["strokes"].([]any)
	if !ok || len(strokes) != 1 {
		t.Fatalf("late snapshot strokes = %v, want 1", snap["strokes"])
	}
	assertStrokeWireShape(t, strokes[0])
}

// assertStrokeWireShape pins the JSON shape of a projected canvas stroke. The Game stores strokes
// as the domain canvasStroke and strokesToWire projects them (issue 89); before that split the
// buffer was the JSON DTO itself, so field casing could not drift. It can now, and the golden
// protocol fixtures cover no drawing state, so the shape is asserted here.
func assertStrokeWireShape(t *testing.T, raw any) {
	t.Helper()
	stroke, isObject := raw.(map[string]any)
	if !isObject {
		t.Fatalf("stroke = %v, want an object", raw)
	}
	for _, key := range []string{"id", "color", "width", "points"} {
		if _, present := stroke[key]; !present {
			t.Errorf("stroke missing %q: %v", key, stroke)
		}
	}
	points, ok := stroke["points"].([]any)
	if !ok || len(points) == 0 {
		t.Fatalf("stroke points = %v, want a non-empty array", stroke["points"])
	}
	assertStrokePointWireShape(t, points[0])
}

// assertStrokePointWireShape pins the drawing sample's JSON keys, which strokePointsToWire now
// produces from the untagged domain strokePoint.
func assertStrokePointWireShape(t *testing.T, raw any) {
	t.Helper()
	point, ok := raw.(map[string]any)
	if !ok {
		t.Fatalf("point = %v, want an object", raw)
	}
	for _, key := range []string{"x", "y"} {
		if _, present := point[key]; !present {
			t.Errorf("point missing %q: %v", key, point)
		}
	}
}

func TestFFADrawingStrokeRelayFanOut(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	defer srv.Close()
	_, describer, watchers := startFFADrawingTurn(t, srv, reg)
	if len(watchers) != 2 {
		t.Fatalf("FFA drawing wants 2 non-Describers, got %d", len(watchers))
	}

	point := registry.StrokePointWire{X: 0.25, Y: 0.5}
	sendCommand(t, describer, "strokeStart", strokeStartCmd{ID: "s1", Color: "#ff5a5f", Width: 5, Point: point})
	for _, w := range watchers {
		got := payloadMap(t, expect(t, w, eventStrokeStarted))
		assertRelayedStrokeStarted(t, got, 0.25, 0.5)
	}
}

func TestDrawingStrokeFromNonDescriberDropped(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	defer srv.Close()
	_, describer, watchers := startDrawingTurn(t, srv, reg)
	watcher := watchers[0]

	// A non-Describer's stroke must not relay. We prove it by sending a valid Describer stroke right
	// after: the watcher's first strokeStarted must be the Describer's, not the dropped one.
	badStart := strokeStartCmd{ID: "bad", Color: "#000", Width: 5, Point: registry.StrokePointWire{X: 0.1, Y: 0.1}}
	goodStart := strokeStartCmd{ID: "good", Color: "#000", Width: 5, Point: registry.StrokePointWire{X: 0.2, Y: 0.2}}
	sendCommand(t, watcher, "strokeStart", badStart)
	sendCommand(t, describer, "strokeStart", goodStart)

	got := payloadMap(t, expect(t, watchers[1], eventStrokeStarted))
	if got["id"] != "good" {
		t.Fatalf("first relayed stroke id = %v, want good (the non-Describer stroke leaked)", got["id"])
	}
}

func TestDrawingStrokeFillAndUndoRelay(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	defer srv.Close()
	gameID, describer, watchers := startDrawingTurn(t, srv, reg)

	sendCommand(t, describer, "strokeStart", strokeStartCmd{
		ID: "s1", Color: "#ff5a5f", Width: 5, Point: registry.StrokePointWire{X: 0.1, Y: 0.1},
	})
	drainAll(t, eventStrokeStarted, watchers...)
	sendCommand(t, describer, "strokeEnd", strokeEndCmd{ID: "s1"})
	drainAll(t, eventStrokeEnded, watchers...)

	sendCommand(t, describer, "strokeFill", strokeFillCmd{
		ID: "fill-1", Color: "#3d8bff", Point: registry.StrokePointWire{X: 0.5, Y: 0.5},
	})
	for _, w := range watchers {
		got := payloadMap(t, expect(t, w, eventStrokeFilled))
		if got["id"] != "fill-1" {
			t.Fatalf("relayed fill id = %v, want fill-1", got["id"])
		}
		if _, leaked := got["entry"]; leaked {
			t.Fatalf("strokeFill relay carried Entry text")
		}
	}

	sendCommand(t, describer, "strokeUndo", struct{}{})
	for _, w := range watchers {
		got := payloadMap(t, expect(t, w, eventStrokeUndone))
		if got["id"] != "fill-1" {
			t.Fatalf("relayed undo id = %v, want fill-1", got["id"])
		}
		if _, leaked := got["entry"]; leaked {
			t.Fatalf("strokeUndo relay carried Entry text")
		}
	}
	if len(reg.Get(gameID).Strokes) != 1 {
		t.Fatalf("buffer after undo = %d strokes, want 1", len(reg.Get(gameID).Strokes))
	}
}

func TestDrawingStrokeClearRelay(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	defer srv.Close()
	gameID, describer, watchers := startDrawingTurn(t, srv, reg)

	sendCommand(t, describer, "strokeStart", strokeStartCmd{
		ID: "s1", Color: "#ff5a5f", Width: 5, Point: registry.StrokePointWire{X: 0.1, Y: 0.1},
	})
	drainAll(t, eventStrokeStarted, watchers...)
	sendCommand(t, describer, "strokeEnd", strokeEndCmd{ID: "s1"})
	drainAll(t, eventStrokeEnded, watchers...)
	if len(reg.Get(gameID).Strokes) != 1 {
		t.Fatalf("buffer before clear = %d strokes, want 1", len(reg.Get(gameID).Strokes))
	}

	sendCommand(t, describer, "strokeClear", struct{}{})
	for _, w := range watchers {
		got := payloadMap(t, expect(t, w, eventStrokeCleared))
		if _, leaked := got["entry"]; leaked {
			t.Fatalf("strokeClear relay carried Entry text")
		}
	}
	if len(reg.Get(gameID).Strokes) != 0 {
		t.Fatalf("buffer after clear = %d strokes, want 0", len(reg.Get(gameID).Strokes))
	}
}

func TestDrawingStrokePointsFloodThrottled(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	defer srv.Close()
	gameID, describer, watchers := startDrawingTurn(t, srv, reg)

	sendCommand(t, describer, "strokeStart", strokeStartCmd{
		ID: "flood", Color: "#000", Width: 5, Point: registry.StrokePointWire{X: 0, Y: 0},
	})
	drainAll(t, eventStrokeStarted, watchers...)

	reg.EditUnderLock(gameID, func(game *domain.Game) {
		game.StrokePointTokens = 0
		game.StrokePointLastRefill = time.Now()
	})

	flood := make([]registry.StrokePointWire, 300)
	for i := range flood {
		flood[i] = registry.StrokePointWire{X: float64(i) / 300, Y: 0.5}
	}
	sendCommand(t, describer, "strokePoints", strokePointsCmd{ID: "flood", Points: flood})

	got := payloadMap(t, expect(t, watchers[0], eventStrokePoints))
	points, ok := got["points"].([]any)
	if !ok {
		t.Fatalf("relayed points missing, got %v", got)
	}
	if len(points) > 10 {
		t.Fatalf("relayed %d points for flooded batch, want heavy coalescing", len(points))
	}
	assertStrokePointWireShape(t, points[0])
	if _, leaked := got["entry"]; leaked {
		t.Fatalf("strokePoints relay carried Entry text")
	}
}
