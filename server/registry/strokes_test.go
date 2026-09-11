package registry

import (
	"encoding/json"
	"errors"
	"math"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

// reachDrawingTurn drives a Game into a live Round 2 Drawing Turn and returns the Game ID and the
// active Describer. The Round-2 advance is forced directly (the round-loop choreography is covered
// elsewhere) so these tests stay focused on the canvas buffer and relay.
func reachDrawingTurn(t *testing.T, reg *Registry, entries ...string) (string, string) {
	t.Helper()
	gameID, _, _, _ := reachPlay(t, reg, entries...) //nolint:dogsled // only the game id is needed here
	game := reg.Get(gameID)
	game.Round2Mode = domain.Round2ModeDrawing
	game.Round = domain.DrawingRound
	// Forcing the Round number forward needs its score subtotal slot too (startNextRoundLocked would add
	// it on the real path), or creditEntry indexes RoundScores out of range.
	game.RoundScores = append(game.RoundScores, game.ZeroScores())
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

	stroke := domain.CanvasStroke{ID: "s1", Color: "#1a1a2e", Width: 5, Points: []domain.StrokePoint{{X: 0.1, Y: 0.2}}}
	if _, ok := reg.StrokeStart(gameID, describerID, stroke); !ok {
		t.Fatalf("StrokeStart rejected for the active Drawing Describer")
	}
	game := reg.Get(gameID)
	if game.LiveStroke == nil || len(game.LiveStroke.Points) != 1 {
		t.Fatalf("LiveStroke after start = %+v, want one point", game.LiveStroke)
	}
	relay, _ := reg.StrokePoints(gameID, describerID, "s1", []domain.StrokePoint{{X: 0.3, Y: 0.4}, {X: 0.5, Y: 0.6}})
	if relay == nil {
		t.Fatalf("StrokePoints rejected")
	}
	if got := len(game.LiveStroke.Points); got != 3 {
		t.Fatalf("LiveStroke points after append = %d, want 3", got)
	}
	if _, ok := reg.StrokeEnd(gameID, describerID, "s1"); !ok {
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
	stroke := domain.CanvasStroke{ID: "x", Color: "#000", Width: 5, Points: []domain.StrokePoint{{X: 0.1, Y: 0.1}}}
	if _, ok := reg.StrokeStart(gameID, other, stroke); ok {
		t.Fatalf("StrokeStart accepted from a non-Describer")
	}
	if reg.Get(gameID).LiveStroke != nil {
		t.Fatalf("a non-Describer stroke mutated the buffer")
	}
}

func TestStrokeRejectedOutsideDrawing(t *testing.T) {
	t.Parallel()
	stroke := domain.CanvasStroke{ID: "s", Color: "#000", Width: 5, Points: []domain.StrokePoint{{X: 0.1, Y: 0.1}}}

	t.Run("round 1", func(t *testing.T) {
		t.Parallel()
		reg := NewRegistry()
		gameID, _, _, _ := reachPlay(t, reg, "Marie Curie")
		game := reg.Get(gameID)
		game.Round2Mode = domain.Round2ModeDrawing // mode is Drawing, but it is still Round 1
		describerID := game.DescriberID
		if _, err := reg.StartTurn(gameID, describerID); err != nil {
			t.Fatalf("StartTurn: %v", err)
		}
		if _, ok := reg.StrokeStart(gameID, describerID, stroke); ok {
			t.Fatalf("StrokeStart accepted in Round 1")
		}
	})

	t.Run("charades mode", func(t *testing.T) {
		t.Parallel()
		reg := NewRegistry()
		gameID, _, _, _ := reachPlay(t, reg, "Marie Curie")
		game := reg.Get(gameID)
		game.Round = domain.DrawingRound // Round 2, but the mode is the default Charades
		describerID := game.DescriberID
		if _, err := reg.StartTurn(gameID, describerID); err != nil {
			t.Fatalf("StartTurn: %v", err)
		}
		if _, ok := reg.StrokeStart(gameID, describerID, stroke); ok {
			t.Fatalf("StrokeStart accepted in Charades mode")
		}
	})

	t.Run("turn not active", func(t *testing.T) {
		t.Parallel()
		reg := NewRegistry()
		gameID, _, _, _ := reachPlay(t, reg, "Marie Curie")
		game := reg.Get(gameID)
		game.Round2Mode = domain.Round2ModeDrawing
		game.Round = domain.DrawingRound // Drawing Round 2, but the Turn is still awaiting Start
		if _, ok := reg.StrokeStart(gameID, game.DescriberID, stroke); ok {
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
	if got := reg.ExpireTurns(now.Add(domain.DefaultTurnDuration + time.Second)); len(got) != 1 {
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
	live := domain.CanvasStroke{ID: "live", Color: "#000", Width: 5, Points: []domain.StrokePoint{{X: 0.2, Y: 0.2}}}
	if _, ok := reg.StrokeStart(gameID, describerID, live); !ok {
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
	snap, _, ok := reg.ScopedSnapshot(gameID, other)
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
	stroke := domain.CanvasStroke{ID: strokeID, Color: "#1a1a2e", Width: 5, Points: []domain.StrokePoint{{X: 0.1, Y: 0.1}}}
	if _, ok := reg.StrokeStart(gameID, describerID, stroke); !ok {
		t.Fatalf("StrokeStart(%q) rejected", strokeID)
	}
	if _, ok := reg.StrokeEnd(gameID, describerID, strokeID); !ok {
		t.Fatalf("StrokeEnd(%q) rejected", strokeID)
	}
}

func TestUpdateSettingsRound2Mode(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	_ = joinPlayers(t, reg, game.ID, "Host")
	drawing := domain.Round2ModeDrawing.String()
	settings, err := reg.UpdateSettings(game.ID, asHost(t, reg, game.ID), nil, nil, &drawing, nil)
	if err != nil {
		t.Fatalf("UpdateSettings: %v", err)
	}
	if settings.Settings.Round2Mode != domain.Round2ModeDrawing.String() {
		t.Fatalf("wire round2Mode = %q, want %q", settings.Settings.Round2Mode, domain.Round2ModeDrawing)
	}
	if reg.Get(game.ID).Round2Mode != domain.Round2ModeDrawing {
		t.Fatalf("stored round2Mode not Drawing")
	}
}

func TestUpdateSettingsRound2ModeOutOfRange(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	_ = joinPlayers(t, reg, game.ID, "Host")
	bad := "scribble"
	_, err := reg.UpdateSettings(game.ID, asHost(t, reg, game.ID), nil, nil, &bad, nil)
	var cmdErr domain.CommandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != domain.SettingsBoundsCode {
		t.Fatalf("UpdateSettings out-of-range = %v, want %s", err, domain.SettingsBoundsCode)
	}
}

func TestUpdateSettingsRound2ModeFrozenAfterLock(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)
	drawing := domain.Round2ModeDrawing.String()
	_, err := reg.UpdateSettings(game.ID, asHost(t, reg, game.ID), nil, nil, &drawing, nil)
	var cmdErr domain.CommandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != wrongStageCode {
		t.Fatalf("UpdateSettings after lock = %v, want %s", err, wrongStageCode)
	}
}

func TestStrokeFillCommitsToBuffer(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	fill := domain.CanvasStroke{
		ID:     "fill-1",
		Color:  "#3d8bff",
		Points: []domain.StrokePoint{{X: 0.5, Y: 0.5}},
	}
	if _, ok := reg.StrokeFill(gameID, describerID, fill); !ok {
		t.Fatalf("StrokeFill rejected")
	}
	game := reg.Get(gameID)
	if len(game.Strokes) != 1 || game.Strokes[0].Tool != "fill" {
		t.Fatalf("buffer after fill = %+v, want one fill stroke", game.Strokes)
	}
	if got := game.CanvasStrokes(); len(got) != 1 {
		t.Fatalf("canvasStrokes = %d, want 1", len(got))
	}
}

func TestStrokeFillRejectedWithLiveStroke(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	open := domain.CanvasStroke{ID: "live", Color: "#000", Width: 5, Points: []domain.StrokePoint{{X: 0.1, Y: 0.1}}}
	if _, ok := reg.StrokeStart(gameID, describerID, open); !ok {
		t.Fatalf("StrokeStart rejected")
	}
	fill := domain.CanvasStroke{ID: "fill-1", Color: "#3d8bff", Points: []domain.StrokePoint{{X: 0.5, Y: 0.5}}}
	if _, ok := reg.StrokeFill(gameID, describerID, fill); ok {
		t.Fatalf("StrokeFill accepted while a stroke is open")
	}
}

func TestStrokeUndoPopsLastStroke(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie", "Eiffel Tower")
	startAndEndStroke(t, reg, gameID, describerID, "s1")
	startAndEndStroke(t, reg, gameID, describerID, "s2")
	id, _, ok := reg.StrokeUndo(gameID, describerID)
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
	if _, _, ok := reg.StrokeUndo(gameID, describerID); ok {
		t.Fatalf("StrokeUndo accepted on empty buffer")
	}
	open := domain.CanvasStroke{ID: "live", Color: "#000", Width: 5, Points: []domain.StrokePoint{{X: 0.1, Y: 0.1}}}
	if _, ok := reg.StrokeStart(gameID, describerID, open); !ok {
		t.Fatalf("StrokeStart rejected")
	}
	if _, _, ok := reg.StrokeUndo(gameID, describerID); ok {
		t.Fatalf("StrokeUndo accepted with live stroke")
	}
}

func TestStrokeClearWipesBuffer(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	startAndEndStroke(t, reg, gameID, describerID, "s1")
	if _, ok := reg.StrokeClear(gameID, describerID); !ok {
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
	if _, ok := reg.StrokeClear(gameID, describerID); ok {
		t.Fatalf("StrokeClear accepted on empty buffer")
	}
}

func TestStrokeClearAbortsLiveStroke(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	open := domain.CanvasStroke{ID: "live", Color: "#000", Width: 5, Points: []domain.StrokePoint{{X: 0.1, Y: 0.1}}}
	if _, ok := reg.StrokeStart(gameID, describerID, open); !ok {
		t.Fatalf("StrokeStart rejected")
	}
	if _, ok := reg.StrokeClear(gameID, describerID); !ok {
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
	stroke := domain.CanvasStroke{
		ID: "e1", Tool: "eraser", Color: "#000", Width: 10, Points: []domain.StrokePoint{{X: 0.2, Y: 0.2}},
	}
	if _, ok := reg.StrokeStart(gameID, describerID, stroke); !ok {
		t.Fatalf("StrokeStart rejected for eraser")
	}
	if _, ok := reg.StrokeEnd(gameID, describerID, "e1"); !ok {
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
	stroke := domain.CanvasStroke{ID: "flood", Color: "#000", Width: 5, Points: []domain.StrokePoint{{X: 0, Y: 0}}}
	if _, ok := reg.StrokeStart(gameID, describerID, stroke); !ok {
		t.Fatalf("StrokeStart rejected")
	}
	game := reg.Get(gameID)
	game.StrokePointTokens = 0
	game.StrokePointLastRefill = time.Now()

	flood := make([]domain.StrokePoint, 500)
	for i := range flood {
		flood[i] = domain.StrokePoint{X: float64(i) / 500, Y: float64(i) / 500}
	}
	relay, _ := reg.StrokePoints(gameID, describerID, "flood", flood)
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
	stroke := domain.CanvasStroke{ID: "clock", Color: "#000", Width: 5, Points: []domain.StrokePoint{{X: 0, Y: 0}}}
	if _, ok := reg.StrokeStart(gameID, describerID, stroke); !ok {
		t.Fatalf("StrokeStart rejected")
	}
	game := reg.Get(gameID)
	game.StrokePointTokens = 1
	game.StrokePointLastRefill = frozen

	flood := make([]domain.StrokePoint, 50)
	for i := range flood {
		flood[i] = domain.StrokePoint{X: float64(i) / 50, Y: float64(i) / 50}
	}
	if relay, _ := reg.StrokePoints(gameID, describerID, "clock", flood); len(relay) == 0 {
		t.Fatal("StrokePoints with one token returned nothing")
	}

	reg.now = func() time.Time { return frozen.Add(2 * time.Second) }
	game.StrokePointTokens = 1
	game.StrokePointLastRefill = frozen
	if relay, _ := reg.StrokePoints(gameID, describerID, "clock", flood); len(relay) <= 1 {
		t.Fatalf("StrokePoints after clock advance relay = %d points, want refill via registry clock", len(relay))
	}
}

func TestStrokePointsCompressionDedup(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	stroke := domain.CanvasStroke{ID: "micro", Color: "#000", Width: 5, Points: []domain.StrokePoint{{X: 0, Y: 0}}}
	if _, ok := reg.StrokeStart(gameID, describerID, stroke); !ok {
		t.Fatalf("StrokeStart rejected")
	}
	micro := make([]domain.StrokePoint, 100)
	for i := range micro {
		micro[i] = domain.StrokePoint{X: 0.0001 * float64(i), Y: 0}
	}
	relay, _ := reg.StrokePoints(gameID, describerID, "micro", micro)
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
	stroke := domain.CanvasStroke{ID: "path", Color: "#000", Width: 5, Points: []domain.StrokePoint{{X: 0, Y: 0}}}
	if _, ok := reg.StrokeStart(gameID, describerID, stroke); !ok {
		t.Fatalf("StrokeStart rejected")
	}
	points := make([]domain.StrokePoint, 60)
	for i := range points {
		points[i] = domain.StrokePoint{X: float64(i) / 60, Y: 0.5}
	}
	relay, _ := reg.StrokePoints(gameID, describerID, "path", points)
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
	dot := []domain.StrokePoint{{X: 0, Y: 0}}
	// Seed the buffer to the stroke-count cap directly (one point each keeps the point cap slack).
	game.Strokes = make([]domain.CanvasStroke, domain.MaxEntryStrokes)
	for i := range game.Strokes {
		game.Strokes[i] = domain.CanvasStroke{ID: "seed", Tool: "pen", Points: dot}
	}
	over := domain.CanvasStroke{ID: "over", Color: "#000", Width: 5, Points: dot}
	if _, ok := reg.StrokeStart(gameID, describerID, over); ok {
		t.Fatalf("StrokeStart accepted over stroke-count cap")
	}
	overFill := domain.CanvasStroke{ID: "overfill", Color: "#000", Points: dot}
	if _, ok := reg.StrokeFill(gameID, describerID, overFill); ok {
		t.Fatalf("StrokeFill accepted over stroke-count cap")
	}
	if got := len(reg.Get(gameID).Strokes); got != domain.MaxEntryStrokes {
		t.Fatalf("buffer strokes = %d, want %d", got, domain.MaxEntryStrokes)
	}
}

func TestStrokeBufferPointCap(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	game := reg.Get(gameID)
	// Seed the buffer to just under the point cap, then open a live stroke and flood it: the append
	// path must coalesce in place rather than grow the buffer past the cap.
	seed := domain.CanvasStroke{ID: "seed", Tool: "pen", Points: make([]domain.StrokePoint, domain.MaxEntryStrokePoints-5)}
	game.Strokes = []domain.CanvasStroke{seed}
	live := domain.CanvasStroke{ID: "live", Color: "#000", Width: 5, Points: []domain.StrokePoint{{X: 0, Y: 0}}}
	if _, ok := reg.StrokeStart(gameID, describerID, live); !ok {
		t.Fatalf("StrokeStart rejected just under cap")
	}
	game.StrokePointLastRefill = time.Time{} // fresh bucket so the rate limiter isn't the binding constraint
	flood := make([]domain.StrokePoint, 500)
	for i := range flood {
		flood[i] = domain.StrokePoint{X: float64(i) / 500, Y: 0.5}
	}
	_, _ = reg.StrokePoints(gameID, describerID, "live", flood)
	// Allow the +1 slack from the transition call that straddles the cap.
	if got := reg.Get(gameID).BufferPointCount(); got > domain.MaxEntryStrokePoints+1 {
		t.Fatalf("buffer points = %d, want <= %d", got, domain.MaxEntryStrokePoints+1)
	}
}

func TestStrokeParamsSanitized(t *testing.T) {
	t.Parallel()
	// The registry stores whatever the handler hands it; the handler is where sanitization happens,
	// so exercise the helpers directly (they are the wire-boundary contract).
	if got := domain.NormalizeStrokeColor("javascript:alert(1)"); got != "#000000" {
		t.Fatalf("NormalizeStrokeColor(malformed) = %q, want #000000", got)
	}
	if got := domain.NormalizeStrokeColor("#2EC27E"); got != "#2EC27E" {
		t.Fatalf("NormalizeStrokeColor(valid) = %q, want passthrough", got)
	}
	if got := domain.NormalizeStrokeColor("#abc"); got != "#abc" {
		t.Fatalf("NormalizeStrokeColor(#rgb) = %q, want passthrough", got)
	}
	if got := domain.ClampStrokeWidth(1e9); got != domain.MaxStrokeWidth {
		t.Fatalf("ClampStrokeWidth(huge) = %v, want %v", got, domain.MaxStrokeWidth)
	}
	if got := domain.ClampStrokeWidth(0); got != domain.MinStrokeWidth {
		t.Fatalf("ClampStrokeWidth(0) = %v, want %v", got, domain.MinStrokeWidth)
	}
	if got := domain.ClampStrokeWidth(math.NaN()); got != domain.MinStrokeWidth {
		t.Fatalf("ClampStrokeWidth(NaN) = %v, want %v", got, domain.MinStrokeWidth)
	}
}

func TestStrokeFillUndoSnapshotExcludesEntry(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie")
	startAndEndStroke(t, reg, gameID, describerID, "s1")
	fill := domain.CanvasStroke{ID: "fill-1", Color: "#2ec27e", Points: []domain.StrokePoint{{X: 0.4, Y: 0.4}}}
	if _, ok := reg.StrokeFill(gameID, describerID, fill); !ok {
		t.Fatalf("StrokeFill rejected")
	}
	if _, _, ok := reg.StrokeUndo(gameID, describerID); !ok {
		t.Fatalf("StrokeUndo rejected")
	}
	other := ""
	for _, p := range reg.Get(gameID).Players {
		if p.ID != describerID {
			other = p.ID
			break
		}
	}
	snap, _, ok := reg.ScopedSnapshot(gameID, other)
	if !ok {
		t.Fatalf("ScopedSnapshot missing")
	}
	if snap.Turn != nil && snap.Turn.Entry != nil {
		t.Fatalf("snapshot leaked Entry text after fill/undo")
	}
}

// TestStrokeWireMappingPreservesJSONShape pins the nil/empty distinction across the domain-to-wire
// mapping added in issue 89. Before the split the Game stored StrokeWire directly, so the buffer
// and the payload could not disagree; now a mapping sits between them and a nil that became an
// empty slice (or the reverse) would silently change `null` to `[]` on the wire.
func TestStrokeWireMappingPreservesJSONShape(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name   string
		points []domain.StrokePoint
		want   string
	}{
		{name: "nil stays null", points: nil, want: `null`},
		{name: "empty stays empty array", points: []domain.StrokePoint{}, want: `[]`},
		{name: "values keep lowercase keys", points: []domain.StrokePoint{{X: 0.25, Y: 0.5}}, want: `[{"x":0.25,"y":0.5}]`},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			t.Parallel()
			encoded, err := json.Marshal(StrokePointsToWire(testCase.points))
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
	buffer := []domain.CanvasStroke{
		{ID: "s1", Color: "#1a1a2e", Width: 5, Points: []domain.StrokePoint{{X: 0.1, Y: 0.2}}},
		{ID: "s2", Tool: "eraser", Color: "#000000", Width: 10, Points: []domain.StrokePoint{{X: 0.3, Y: 0.4}}},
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

func TestStrokeRelayCarriesCanvasGenAndGotItBumpsIt(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, describerID := reachDrawingTurn(t, reg, "Marie Curie", "Eiffel Tower")
	before := reg.Get(gameID).CanvasGen
	if before == 0 {
		t.Fatal("StartTurn should have wiped the canvas and bumped CanvasGen")
	}
	stroke := domain.CanvasStroke{ID: "s1", Color: "#1a1a2e", Width: 5, Points: []domain.StrokePoint{{X: 0.1, Y: 0.2}}}
	gen, ok := reg.StrokeStart(gameID, describerID, stroke)
	if !ok {
		t.Fatal("StrokeStart rejected")
	}
	if gen != before {
		t.Fatalf("StrokeStart canvasGen = %d, want %d", gen, before)
	}
	if _, err := reg.GotIt(gameID, describerID, ""); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	after := reg.Get(gameID).CanvasGen
	if after <= before {
		t.Fatalf("CanvasGen after GotIt = %d, want > %d", after, before)
	}
}
