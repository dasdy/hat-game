package main

import (
	"encoding/json"
	"errors"
	"math"
	"testing"
	"time"
)

// reachDrawingTurn drives a Game into a live Round 2 Drawing Turn and returns the Game ID and the
// active Describer. The Round-2 advance is forced directly (the round-loop choreography is covered
// elsewhere) so these tests stay focused on the canvas buffer and relay.
func reachDrawingTurn(t *testing.T, reg *Registry, entries ...string) (string, string) {
	t.Helper()
	gameID, _, _, _ := reachPlay(t, reg, entries...) //nolint:dogsled // only the game id is needed here
	game := reg.Get(gameID)
	game.Round2Mode = Round2ModeDrawing
	game.Round = drawingRound
	// Forcing the Round number forward needs its score subtotal slot too (startNextRound would add
	// it on the real path), or creditEntry indexes RoundScores out of range.
	game.RoundScores = append(game.RoundScores, game.zeroScores())
	describerID := game.DescriberID
	if _, err := reg.StartTurn(gameID, describerID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	return gameID, describerID
}

func TestStrokeBufferLifecycle(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie", "Eiffel Tower")

	stroke := canvasStroke{ID: "s1", Color: "#1a1a2e", Width: 5, Points: []strokePoint{{X: 0.1, Y: 0.2}}}
	if !reg.StrokeStart(gameID, describerID, stroke) {
		t.Fatalf("StrokeStart rejected for the active Drawing Describer")
	}
	game := reg.Get(gameID)
	if game.LiveStroke == nil || len(game.LiveStroke.Points) != 1 {
		t.Fatalf("LiveStroke after start = %+v, want one point", game.LiveStroke)
	}
	relay := reg.StrokePoints(gameID, describerID, "s1", []strokePoint{{X: 0.3, Y: 0.4}, {X: 0.5, Y: 0.6}})
	if relay == nil {
		t.Fatalf("StrokePoints rejected")
	}
	if got := len(game.LiveStroke.Points); got != 3 {
		t.Fatalf("LiveStroke points after append = %d, want 3", got)
	}
	if !reg.StrokeEnd(gameID, describerID, "s1") {
		t.Fatalf("StrokeEnd rejected")
	}
	if game.LiveStroke != nil {
		t.Fatalf("LiveStroke after end = %+v, want nil", game.LiveStroke)
	}
	if len(game.Strokes) != 1 || len(game.Strokes[0].Points) != 3 {
		t.Fatalf("completed buffer = %+v, want one 3-point stroke", game.Strokes)
	}
}

func TestStrokeRejectedForNonDescriber(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	other := ""
	for _, p := range reg.Get(gameID).Players {
		if p.ID != describerID {
			other = p.ID
			break
		}
	}
	stroke := canvasStroke{ID: "x", Color: "#000", Width: 5, Points: []strokePoint{{X: 0.1, Y: 0.1}}}
	if reg.StrokeStart(gameID, other, stroke) {
		t.Fatalf("StrokeStart accepted from a non-Describer")
	}
	if reg.Get(gameID).LiveStroke != nil {
		t.Fatalf("a non-Describer stroke mutated the buffer")
	}
}

func TestStrokeRejectedOutsideDrawing(t *testing.T) {
	t.Parallel()
	stroke := canvasStroke{ID: "s", Color: "#000", Width: 5, Points: []strokePoint{{X: 0.1, Y: 0.1}}}

	t.Run("round 1", func(t *testing.T) {
		t.Parallel()
		reg := NewRegistry()
		gameID, _, _, _ := reachPlay(t, reg, "Marie Curie")
		game := reg.Get(gameID)
		game.Round2Mode = Round2ModeDrawing // mode is Drawing, but it is still Round 1
		describerID := game.DescriberID
		if _, err := reg.StartTurn(gameID, describerID); err != nil {
			t.Fatalf("StartTurn: %v", err)
		}
		if reg.StrokeStart(gameID, describerID, stroke) {
			t.Fatalf("StrokeStart accepted in Round 1")
		}
	})

	t.Run("charades mode", func(t *testing.T) {
		t.Parallel()
		reg := NewRegistry()
		gameID, _, _, _ := reachPlay(t, reg, "Marie Curie")
		game := reg.Get(gameID)
		game.Round = drawingRound // Round 2, but the mode is the default Charades
		describerID := game.DescriberID
		if _, err := reg.StartTurn(gameID, describerID); err != nil {
			t.Fatalf("StartTurn: %v", err)
		}
		if reg.StrokeStart(gameID, describerID, stroke) {
			t.Fatalf("StrokeStart accepted in Charades mode")
		}
	})

	t.Run("turn not active", func(t *testing.T) {
		t.Parallel()
		reg := NewRegistry()
		gameID, _, _, _ := reachPlay(t, reg, "Marie Curie")
		game := reg.Get(gameID)
		game.Round2Mode = Round2ModeDrawing
		game.Round = drawingRound // Drawing Round 2, but the Turn is still awaiting Start
		if reg.StrokeStart(gameID, game.DescriberID, stroke) {
			t.Fatalf("StrokeStart accepted before the Turn started")
		}
	})
}

func TestStrokesClearedOnGotIt(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	// Two Entries so "Got it" continues the Turn (the next Entry is drawn) rather than ending it.
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie", "Eiffel Tower")
	startAndEndStroke(t, reg, gameID, describerID, "s1")
	if len(reg.Get(gameID).Strokes) != 1 {
		t.Fatalf("buffer not populated before Got it")
	}
	if _, err := reg.GotIt(gameID, describerID, ""); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if got := reg.Get(gameID).Strokes; len(got) != 0 {
		t.Fatalf("buffer after Got it = %+v, want empty (canvas clears for the next Entry)", got)
	}
}

func TestStrokesClearedOnTimeout(t *testing.T) {
	t.Parallel()
	now := time.Unix(0, 0)
	reg := withClock(now)
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	startAndEndStroke(t, reg, gameID, describerID, "s1")
	if len(reg.Get(gameID).Strokes) != 1 {
		t.Fatalf("buffer not populated before timeout")
	}
	if got := reg.ExpireTurns(now.Add(defaultTurnDuration + time.Second)); len(got) != 1 {
		t.Fatalf("ExpireTurns = %d transitions, want 1", len(got))
	}
	if got := reg.Get(gameID).Strokes; len(got) != 0 {
		t.Fatalf("buffer after timeout = %+v, want empty", got)
	}
}

func TestStrokesInScopedSnapshot(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	startAndEndStroke(t, reg, gameID, describerID, "done")
	// Leave a second stroke in progress so the snapshot must include the live stroke too.
	live := canvasStroke{ID: "live", Color: "#000", Width: 5, Points: []strokePoint{{X: 0.2, Y: 0.2}}}
	if !reg.StrokeStart(gameID, describerID, live) {
		t.Fatalf("StrokeStart for the live stroke rejected")
	}

	// A non-Describer rebuilds the public canvas from the snapshot (and never sees the Entry text).
	other := ""
	for _, p := range reg.Get(gameID).Players {
		if p.ID != describerID {
			other = p.ID
			break
		}
	}
	snap, ok := reg.ScopedSnapshot(gameID, other)
	if !ok {
		t.Fatalf("ScopedSnapshot missing")
	}
	if len(snap.Strokes) != 2 {
		t.Fatalf("snapshot strokes = %d, want 2 (completed + live)", len(snap.Strokes))
	}
	if snap.Turn != nil && snap.Turn.Entry != nil {
		t.Fatalf("snapshot leaked the Entry to a non-Describer")
	}
}

func startAndEndStroke(t *testing.T, reg *Registry, gameID, describerID, strokeID string) {
	t.Helper()
	stroke := canvasStroke{ID: strokeID, Color: "#1a1a2e", Width: 5, Points: []strokePoint{{X: 0.1, Y: 0.1}}}
	if !reg.StrokeStart(gameID, describerID, stroke) {
		t.Fatalf("StrokeStart(%q) rejected", strokeID)
	}
	if !reg.StrokeEnd(gameID, describerID, strokeID) {
		t.Fatalf("StrokeEnd(%q) rejected", strokeID)
	}
}

func TestUpdateSettingsRound2Mode(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	drawing := round2ModeDrawing
	settings, err := reg.UpdateSettings(game.ID, nil, nil, &drawing, nil)
	if err != nil {
		t.Fatalf("UpdateSettings: %v", err)
	}
	if settings.Round2Mode != round2ModeDrawing {
		t.Fatalf("wire round2Mode = %q, want %q", settings.Round2Mode, round2ModeDrawing)
	}
	if reg.Get(game.ID).Round2Mode != Round2ModeDrawing {
		t.Fatalf("stored round2Mode not Drawing")
	}
}

func TestUpdateSettingsRound2ModeOutOfRange(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	bad := "scribble"
	_, err := reg.UpdateSettings(game.ID, nil, nil, &bad, nil)
	var cmdErr commandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != settingsBoundsCode {
		t.Fatalf("UpdateSettings out-of-range = %v, want %s", err, settingsBoundsCode)
	}
}

func TestUpdateSettingsRound2ModeFrozenAfterLock(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)
	drawing := round2ModeDrawing
	_, err := reg.UpdateSettings(game.ID, nil, nil, &drawing, nil)
	var cmdErr commandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != wrongStageCode {
		t.Fatalf("UpdateSettings after lock = %v, want %s", err, wrongStageCode)
	}
}

func TestStrokeFillCommitsToBuffer(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	fill := canvasStroke{
		ID:     "fill-1",
		Color:  "#3d8bff",
		Points: []strokePoint{{X: 0.5, Y: 0.5}},
	}
	if !reg.StrokeFill(gameID, describerID, fill) {
		t.Fatalf("StrokeFill rejected")
	}
	game := reg.Get(gameID)
	if len(game.Strokes) != 1 || game.Strokes[0].Tool != "fill" {
		t.Fatalf("buffer after fill = %+v, want one fill stroke", game.Strokes)
	}
	if got := game.canvasStrokes(); len(got) != 1 {
		t.Fatalf("canvasStrokes = %d, want 1", len(got))
	}
}

func TestStrokeFillRejectedWithLiveStroke(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	open := canvasStroke{ID: "live", Color: "#000", Width: 5, Points: []strokePoint{{X: 0.1, Y: 0.1}}}
	if !reg.StrokeStart(gameID, describerID, open) {
		t.Fatalf("StrokeStart rejected")
	}
	fill := canvasStroke{ID: "fill-1", Color: "#3d8bff", Points: []strokePoint{{X: 0.5, Y: 0.5}}}
	if reg.StrokeFill(gameID, describerID, fill) {
		t.Fatalf("StrokeFill accepted while a stroke is open")
	}
}

func TestStrokeUndoPopsLastStroke(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie", "Eiffel Tower")
	startAndEndStroke(t, reg, gameID, describerID, "s1")
	startAndEndStroke(t, reg, gameID, describerID, "s2")
	id, ok := reg.StrokeUndo(gameID, describerID)
	if !ok || id != "s2" {
		t.Fatalf("StrokeUndo = (%q, %v), want (s2, true)", id, ok)
	}
	if len(reg.Get(gameID).Strokes) != 1 || reg.Get(gameID).Strokes[0].ID != "s1" {
		t.Fatalf("buffer after undo = %+v, want only s1", reg.Get(gameID).Strokes)
	}
}

func TestStrokeUndoRejectedWithLiveStrokeOrEmpty(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	if _, ok := reg.StrokeUndo(gameID, describerID); ok {
		t.Fatalf("StrokeUndo accepted on empty buffer")
	}
	open := canvasStroke{ID: "live", Color: "#000", Width: 5, Points: []strokePoint{{X: 0.1, Y: 0.1}}}
	if !reg.StrokeStart(gameID, describerID, open) {
		t.Fatalf("StrokeStart rejected")
	}
	if _, ok := reg.StrokeUndo(gameID, describerID); ok {
		t.Fatalf("StrokeUndo accepted with live stroke")
	}
}

func TestStrokeClearWipesBuffer(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	startAndEndStroke(t, reg, gameID, describerID, "s1")
	if !reg.StrokeClear(gameID, describerID) {
		t.Fatalf("StrokeClear rejected")
	}
	game := reg.Get(gameID)
	if len(game.Strokes) != 0 || game.LiveStroke != nil {
		t.Fatalf("buffer after clear = strokes:%d live:%v, want empty", len(game.Strokes), game.LiveStroke)
	}
}

func TestStrokeClearRejectedWhenEmpty(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	if reg.StrokeClear(gameID, describerID) {
		t.Fatalf("StrokeClear accepted on empty buffer")
	}
}

func TestStrokeClearAbortsLiveStroke(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	open := canvasStroke{ID: "live", Color: "#000", Width: 5, Points: []strokePoint{{X: 0.1, Y: 0.1}}}
	if !reg.StrokeStart(gameID, describerID, open) {
		t.Fatalf("StrokeStart rejected")
	}
	if !reg.StrokeClear(gameID, describerID) {
		t.Fatalf("StrokeClear rejected with live stroke")
	}
	game := reg.Get(gameID)
	if len(game.Strokes) != 0 || game.LiveStroke != nil {
		t.Fatalf("buffer after clear = strokes:%d live:%v, want empty", len(game.Strokes), game.LiveStroke)
	}
}

func TestStrokeEraserToolRoundTrip(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	stroke := canvasStroke{ID: "e1", Tool: "eraser", Color: "#000", Width: 10, Points: []strokePoint{{X: 0.2, Y: 0.2}}}
	if !reg.StrokeStart(gameID, describerID, stroke) {
		t.Fatalf("StrokeStart rejected for eraser")
	}
	if !reg.StrokeEnd(gameID, describerID, "e1") {
		t.Fatalf("StrokeEnd rejected")
	}
	got := reg.Get(gameID).Strokes[0]
	if got.Tool != "eraser" {
		t.Fatalf("stored tool = %q, want eraser", got.Tool)
	}
}

func TestStrokePointsFloodCoalesces(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	stroke := canvasStroke{ID: "flood", Color: "#000", Width: 5, Points: []strokePoint{{X: 0, Y: 0}}}
	if !reg.StrokeStart(gameID, describerID, stroke) {
		t.Fatalf("StrokeStart rejected")
	}
	game := reg.Get(gameID)
	game.strokePointTokens = 0
	game.strokePointLastRefill = time.Now()

	flood := make([]strokePoint, 500)
	for i := range flood {
		flood[i] = strokePoint{X: float64(i) / 500, Y: float64(i) / 500}
	}
	relay := reg.StrokePoints(gameID, describerID, "flood", flood)
	if len(relay) == 0 {
		t.Fatalf("StrokePoints flood returned nothing to relay")
	}
	if got := len(game.LiveStroke.Points); got > 200 {
		t.Fatalf("buffer after flood = %d points, want coalesced well below 500", got)
	}
	if game.LiveStroke.Points[len(game.LiveStroke.Points)-1] != flood[len(flood)-1] {
		t.Fatalf("coalesced stroke did not track the latest sample")
	}
}

func TestStrokePointsUsesRegistryClock(t *testing.T) {
	t.Parallel()
	frozen := time.Date(2026, 6, 28, 12, 0, 0, 0, time.UTC)
	reg := withClock(frozen)
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	stroke := canvasStroke{ID: "clock", Color: "#000", Width: 5, Points: []strokePoint{{X: 0, Y: 0}}}
	if !reg.StrokeStart(gameID, describerID, stroke) {
		t.Fatalf("StrokeStart rejected")
	}
	game := reg.Get(gameID)
	game.strokePointTokens = 1
	game.strokePointLastRefill = frozen

	flood := make([]strokePoint, 50)
	for i := range flood {
		flood[i] = strokePoint{X: float64(i) / 50, Y: float64(i) / 50}
	}
	if relay := reg.StrokePoints(gameID, describerID, "clock", flood); len(relay) == 0 {
		t.Fatal("StrokePoints with one token returned nothing")
	}

	reg.now = func() time.Time { return frozen.Add(2 * time.Second) }
	game.strokePointTokens = 1
	game.strokePointLastRefill = frozen
	if relay := reg.StrokePoints(gameID, describerID, "clock", flood); len(relay) <= 1 {
		t.Fatalf("StrokePoints after clock advance relay = %d points, want refill via registry clock", len(relay))
	}
}

func TestStrokePointsCompressionDedup(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	stroke := canvasStroke{ID: "micro", Color: "#000", Width: 5, Points: []strokePoint{{X: 0, Y: 0}}}
	if !reg.StrokeStart(gameID, describerID, stroke) {
		t.Fatalf("StrokeStart rejected")
	}
	micro := make([]strokePoint, 100)
	for i := range micro {
		micro[i] = strokePoint{X: 0.0001 * float64(i), Y: 0}
	}
	relay := reg.StrokePoints(gameID, describerID, "micro", micro)
	game := reg.Get(gameID)
	if len(relay) > 5 {
		t.Fatalf("relay after micro-moves = %d points, want heavy dedup", len(relay))
	}
	if len(game.LiveStroke.Points) > 5 {
		t.Fatalf("buffer after micro-moves = %d points, want heavy dedup", len(game.LiveStroke.Points))
	}
}

func TestStrokePointsLegitimatePathPreserved(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	stroke := canvasStroke{ID: "path", Color: "#000", Width: 5, Points: []strokePoint{{X: 0, Y: 0}}}
	if !reg.StrokeStart(gameID, describerID, stroke) {
		t.Fatalf("StrokeStart rejected")
	}
	points := make([]strokePoint, 60)
	for i := range points {
		points[i] = strokePoint{X: float64(i) / 60, Y: 0.5}
	}
	relay := reg.StrokePoints(gameID, describerID, "path", points)
	if len(relay) != 60 {
		t.Fatalf("relay points = %d, want all 60 for legitimate draw", len(relay))
	}
	game := reg.Get(gameID)
	if len(game.LiveStroke.Points) != 61 {
		t.Fatalf("buffer points = %d, want 61 (start + 60)", len(game.LiveStroke.Points))
	}
}

func TestStrokeBufferStrokeCountCap(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	game := reg.Get(gameID)
	dot := []strokePoint{{X: 0, Y: 0}}
	// Seed the buffer to the stroke-count cap directly (one point each keeps the point cap slack).
	game.Strokes = make([]canvasStroke, maxEntryStrokes)
	for i := range game.Strokes {
		game.Strokes[i] = canvasStroke{ID: "seed", Tool: "pen", Points: dot}
	}
	over := canvasStroke{ID: "over", Color: "#000", Width: 5, Points: dot}
	if reg.StrokeStart(gameID, describerID, over) {
		t.Fatalf("StrokeStart accepted over stroke-count cap")
	}
	overFill := canvasStroke{ID: "overfill", Color: "#000", Points: dot}
	if reg.StrokeFill(gameID, describerID, overFill) {
		t.Fatalf("StrokeFill accepted over stroke-count cap")
	}
	if got := len(reg.Get(gameID).Strokes); got != maxEntryStrokes {
		t.Fatalf("buffer strokes = %d, want %d", got, maxEntryStrokes)
	}
}

func TestStrokeBufferPointCap(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	game := reg.Get(gameID)
	// Seed the buffer to just under the point cap, then open a live stroke and flood it: the append
	// path must coalesce in place rather than grow the buffer past the cap.
	seed := canvasStroke{ID: "seed", Tool: "pen", Points: make([]strokePoint, maxEntryStrokePoints-5)}
	game.Strokes = []canvasStroke{seed}
	live := canvasStroke{ID: "live", Color: "#000", Width: 5, Points: []strokePoint{{X: 0, Y: 0}}}
	if !reg.StrokeStart(gameID, describerID, live) {
		t.Fatalf("StrokeStart rejected just under cap")
	}
	game.strokePointLastRefill = time.Time{} // fresh bucket so the rate limiter isn't the binding constraint
	flood := make([]strokePoint, 500)
	for i := range flood {
		flood[i] = strokePoint{X: float64(i) / 500, Y: 0.5}
	}
	reg.StrokePoints(gameID, describerID, "live", flood)
	// Allow the +1 slack from the transition call that straddles the cap.
	if got := reg.Get(gameID).bufferPointCount(); got > maxEntryStrokePoints+1 {
		t.Fatalf("buffer points = %d, want <= %d", got, maxEntryStrokePoints+1)
	}
}

func TestStrokeParamsSanitized(t *testing.T) {
	t.Parallel()
	// The registry stores whatever the handler hands it; the handler is where sanitization happens,
	// so exercise the helpers directly (they are the wire-boundary contract).
	if got := normalizeStrokeColor("javascript:alert(1)"); got != "#000000" {
		t.Fatalf("normalizeStrokeColor(malformed) = %q, want #000000", got)
	}
	if got := normalizeStrokeColor("#2EC27E"); got != "#2EC27E" {
		t.Fatalf("normalizeStrokeColor(valid) = %q, want passthrough", got)
	}
	if got := normalizeStrokeColor("#abc"); got != "#abc" {
		t.Fatalf("normalizeStrokeColor(#rgb) = %q, want passthrough", got)
	}
	if got := clampStrokeWidth(1e9); got != maxStrokeWidth {
		t.Fatalf("clampStrokeWidth(huge) = %v, want %v", got, maxStrokeWidth)
	}
	if got := clampStrokeWidth(0); got != minStrokeWidth {
		t.Fatalf("clampStrokeWidth(0) = %v, want %v", got, minStrokeWidth)
	}
	if got := clampStrokeWidth(math.NaN()); got != minStrokeWidth {
		t.Fatalf("clampStrokeWidth(NaN) = %v, want %v", got, minStrokeWidth)
	}
}

func TestStrokeFillUndoSnapshotExcludesEntry(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	startAndEndStroke(t, reg, gameID, describerID, "s1")
	fill := canvasStroke{ID: "fill-1", Color: "#2ec27e", Points: []strokePoint{{X: 0.4, Y: 0.4}}}
	if !reg.StrokeFill(gameID, describerID, fill) {
		t.Fatalf("StrokeFill rejected")
	}
	if _, ok := reg.StrokeUndo(gameID, describerID); !ok {
		t.Fatalf("StrokeUndo rejected")
	}
	other := ""
	for _, p := range reg.Get(gameID).Players {
		if p.ID != describerID {
			other = p.ID
			break
		}
	}
	snap, ok := reg.ScopedSnapshot(gameID, other)
	if !ok {
		t.Fatalf("ScopedSnapshot missing")
	}
	if snap.Turn != nil && snap.Turn.Entry != nil {
		t.Fatalf("snapshot leaked Entry text after fill/undo")
	}
	for _, s := range snap.Strokes {
		if s.ID == "" {
			continue
		}
		// strokeWire carries no entry field; this is a compile-time shape check at runtime.
	}
}

// TestStrokeWireMappingPreservesJSONShape pins the nil/empty distinction across the domain-to-wire
// mapping added in issue 89. Before the split the Game stored strokeWire directly, so the buffer
// and the payload could not disagree; now a mapping sits between them and a nil that became an
// empty slice (or the reverse) would silently change `null` to `[]` on the wire.
func TestStrokeWireMappingPreservesJSONShape(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name   string
		points []strokePoint
		want   string
	}{
		{name: "nil stays null", points: nil, want: `null`},
		{name: "empty stays empty array", points: []strokePoint{}, want: `[]`},
		{name: "values keep lowercase keys", points: []strokePoint{{X: 0.25, Y: 0.5}}, want: `[{"x":0.25,"y":0.5}]`},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			t.Parallel()
			encoded, err := json.Marshal(strokePointsToWire(testCase.points))
			if err != nil {
				t.Fatalf("marshal: %v", err)
			}
			if string(encoded) != testCase.want {
				t.Fatalf("points JSON = %s, want %s", encoded, testCase.want)
			}
		})
	}
}

// TestStrokesToWireRoundTripsThroughJSON pins the whole projected stroke, including that an empty
// Tool is omitted (issue 11 snapshots omit it) and that a nil buffer marshals to null.
func TestStrokesToWireRoundTripsThroughJSON(t *testing.T) {
	t.Parallel()
	if encoded, err := json.Marshal(strokesToWire(nil)); err != nil || string(encoded) != "null" {
		t.Fatalf("nil buffer JSON = %s (err %v), want null", encoded, err)
	}
	buffer := []canvasStroke{
		{ID: "s1", Color: "#1a1a2e", Width: 5, Points: []strokePoint{{X: 0.1, Y: 0.2}}},
		{ID: "s2", Tool: "eraser", Color: "#000000", Width: 10, Points: []strokePoint{{X: 0.3, Y: 0.4}}},
	}
	encoded, err := json.Marshal(strokesToWire(buffer))
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	want := `[{"id":"s1","color":"#1a1a2e","width":5,"points":[{"x":0.1,"y":0.2}]},` +
		`{"id":"s2","tool":"eraser","color":"#000000","width":10,"points":[{"x":0.3,"y":0.4}]}]`
	if string(encoded) != want {
		t.Fatalf("strokes JSON =\n%s\nwant\n%s", encoded, want)
	}
}
