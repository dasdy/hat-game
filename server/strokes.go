package main

import (
	"math"
	"time"
)

// Drawing-canvas stroke relay and per-Entry buffer (issue 11, ADR 0005). Strokes are a parallel,
// non-sequenced channel on the existing WebSocket: the server relays them Describer → all other
// clients in real time and holds a per-Entry buffer so a reconnecting client rebuilds the canvas
// from the scoped snapshot. Strokes never enter the sequenced domain event log, and the server
// does not inspect their content (drawing rules are honor-system, ADR 0003).
//
// Issue 12 adds stroke flood protection via a per-Game token bucket on point samples.

const (
	// strokePointRate is how many point samples per second the Describer may relay under sustained
	// load. ~60 Hz legitimate rAF sampling fits comfortably; abuse is trimmed by coalescing.
	strokePointRate = 120.0
	// strokePointBurst is the bucket capacity (allows short bursts above the steady rate).
	strokePointBurst = 180.0
	// strokeCompressionEnabled mirrors the frontend toggle (issue 36): when true, min-distance
	// dedup runs on ingest before the flood bucket; when false, points append verbatim.
	strokeCompressionEnabled = true
	// strokeMinDistance is the normalized Euclidean ε for server-side dedup (mirrors frontend).
	strokeMinDistance = 0.002
)

// strokePoint is one sample of a stroke in canvas-normalized [0,1] coordinates, so a stroke
// replays correctly on canvases of any pixel size.
type strokePoint struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// strokeWire is one canvas stroke: a stable id, tool, pen color and width, and the sampled path.
// Tool defaults to "pen" when empty (issue 11 snapshots omit it).
type strokeWire struct {
	ID     string        `json:"id"`
	Tool   string        `json:"tool,omitempty"`
	Color  string        `json:"color"`
	Width  float64       `json:"width"`
	Points []strokePoint `json:"points"`
}

func strokeToolOrPen(tool string) string {
	if tool == "" {
		return "pen"
	}
	return tool
}

// clearStrokes wipes the canvas buffer for the current Entry. It is called wherever the in-hand
// Entry changes or leaves play (drawEntry, readyNextDescriber, finish), so the buffer lifecycle
// rides the Entry lifecycle with no separate bookkeeping. The caller must hold the registry lock.
func (g *Game) clearStrokes() {
	g.Strokes = nil
	g.LiveStroke = nil
	g.strokePointTokens = strokePointBurst
	g.strokePointLastRefill = time.Time{}
}

// canvasStrokes returns the completed strokes plus the in-progress one (if any), so a reconnect
// snapshot rebuilds the canvas exactly as the live clients see it. The caller must hold the
// registry lock.
func (g *Game) canvasStrokes() []strokeWire {
	out := make([]strokeWire, 0, len(g.Strokes)+1)
	out = append(out, g.Strokes...)
	if g.LiveStroke != nil {
		out = append(out, *g.LiveStroke)
	}
	return out
}

// requireDrawingDescriber gates a stroke command: it must come from the active Describer during a
// live Round 2 Drawing Turn. Anything else (wrong stage, Charades, not Round 2, no live Turn, or a
// non-Describer) is rejected, so only the Describer can draw. The caller must hold the registry lock.
func (g *Game) requireDrawingDescriber(playerID string) bool {
	return g.Stage == StagePlay &&
		g.Round == drawingRound &&
		g.Round2Mode == Round2ModeDrawing &&
		g.inTurnProgress() &&
		playerID != "" &&
		playerID == g.DescriberID
}

func (g *Game) refillStrokeTokens(now time.Time) {
	if g.strokePointLastRefill.IsZero() {
		g.strokePointLastRefill = now
		g.strokePointTokens = strokePointBurst
		return
	}
	elapsed := now.Sub(g.strokePointLastRefill).Seconds()
	g.strokePointLastRefill = now
	g.strokePointTokens += elapsed * strokePointRate
	if g.strokePointTokens > strokePointBurst {
		g.strokePointTokens = strokePointBurst
	}
}

// consumeStrokePoints deducts up to n tokens and returns how many point samples may be accepted.
func (g *Game) consumeStrokePoints(pointCount int, now time.Time) int {
	if pointCount <= 0 {
		return 0
	}
	g.refillStrokeTokens(now)
	granted := int(g.strokePointTokens)
	if granted > pointCount {
		granted = pointCount
	}
	g.strokePointTokens -= float64(granted)
	return granted
}

func pointsEqual(a, b strokePoint) bool {
	return a.X == b.X && a.Y == b.Y
}

func strokeDistance(a, b strokePoint) float64 {
	dx := a.X - b.X
	dy := a.Y - b.Y
	return math.Hypot(dx, dy)
}

func filterStrokePointsForBuffer(points []strokePoint, lastStored *strokePoint, minDistance float64) []strokePoint {
	if len(points) == 0 {
		return nil
	}
	out := make([]strokePoint, 0, len(points))
	var cursor *strokePoint
	if lastStored != nil {
		cursor = lastStored
	}
	for _, point := range points {
		if cursor == nil || strokeDistance(point, *cursor) >= minDistance {
			out = append(out, point)
			cursor = &out[len(out)-1]
		}
	}
	return out
}

// filterIncomingStrokePoints drops sub-ε samples against the last stored point. The caller
// (appendStrokePoints) has already guaranteed g.LiveStroke != nil.
func (g *Game) filterIncomingStrokePoints(points []strokePoint) []strokePoint {
	if !strokeCompressionEnabled {
		return points
	}
	var last *strokePoint
	if n := len(g.LiveStroke.Points); n > 0 {
		last = &g.LiveStroke.Points[n-1]
	}
	return filterStrokePointsForBuffer(points, last, strokeMinDistance)
}

// appendStrokePoints folds incoming samples into LiveStroke under the token bucket. It returns the
// subset to relay (may be smaller than the input when throttled, or a single coalesced point).
func (g *Game) appendStrokePoints(points []strokePoint, now time.Time) []strokePoint {
	if len(points) == 0 || g.LiveStroke == nil {
		return nil
	}
	points = g.filterIncomingStrokePoints(points)
	if len(points) == 0 {
		return nil
	}
	granted := g.consumeStrokePoints(len(points), now)
	if granted >= len(points) {
		g.LiveStroke.Points = append(g.LiveStroke.Points, points...)
		return points
	}
	last := points[len(points)-1]
	if granted > 0 {
		relay := points[:granted]
		g.LiveStroke.Points = append(g.LiveStroke.Points, relay...)
		if len(g.LiveStroke.Points) == 0 || !pointsEqual(g.LiveStroke.Points[len(g.LiveStroke.Points)-1], last) {
			g.LiveStroke.Points = append(g.LiveStroke.Points, last)
			relay = append(relay, last)
		} else {
			g.LiveStroke.Points[len(g.LiveStroke.Points)-1] = last
		}
		return relay
	}
	// Over limit: coalesce to the latest sample so the stroke tracks the pointer without growing.
	if len(g.LiveStroke.Points) == 0 {
		g.LiveStroke.Points = append(g.LiveStroke.Points, last)
		return []strokePoint{last}
	}
	prev := g.LiveStroke.Points[len(g.LiveStroke.Points)-1]
	g.LiveStroke.Points[len(g.LiveStroke.Points)-1] = last
	if pointsEqual(prev, last) {
		return nil
	}
	return []strokePoint{last}
}

// StrokeStart opens a new stroke in the canvas buffer. It returns false (no relay) when the sender
// is not the active Drawing Describer.
func (r *Registry) StrokeStart(gameID, playerID string, stroke strokeWire) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists || !game.requireDrawingDescriber(playerID) {
		return false
	}
	stroke.Tool = strokeToolOrPen(stroke.Tool)
	next := stroke
	game.LiveStroke = &next
	return true
}

// StrokePoints appends samples to the in-progress stroke under flood protection. It returns the
// points to relay (nil when rejected or nothing new after coalescing).
func (r *Registry) StrokePoints(gameID, playerID, strokeID string, points []strokePoint) []strokePoint {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists || !game.requireDrawingDescriber(playerID) {
		return nil
	}
	if game.LiveStroke == nil || game.LiveStroke.ID != strokeID {
		return nil
	}
	return game.appendStrokePoints(points, time.Now())
}

// StrokeEnd commits the in-progress stroke to the completed buffer. It returns false when the
// sender is not the active Drawing Describer or no matching stroke is open.
func (r *Registry) StrokeEnd(gameID, playerID, strokeID string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists || !game.requireDrawingDescriber(playerID) {
		return false
	}
	if game.LiveStroke == nil || game.LiveStroke.ID != strokeID {
		return false
	}
	game.Strokes = append(game.Strokes, *game.LiveStroke)
	game.LiveStroke = nil
	return true
}

// StrokeFill commits an atomic fill stroke directly to the buffer. It returns false when the
// sender is not the active Drawing Describer or a stroke is still in progress.
func (r *Registry) StrokeFill(gameID, playerID string, stroke strokeWire) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists || !game.requireDrawingDescriber(playerID) {
		return false
	}
	if game.LiveStroke != nil {
		return false
	}
	stroke.Tool = "fill"
	game.Strokes = append(game.Strokes, stroke)
	return true
}

// StrokeClear wipes the canvas buffer for the current Entry. It returns false when the sender is
// not the active Drawing Describer or the buffer is already empty.
func (r *Registry) StrokeClear(gameID, playerID string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists || !game.requireDrawingDescriber(playerID) {
		return false
	}
	if len(game.Strokes) == 0 && game.LiveStroke == nil {
		return false
	}
	game.clearStrokes()
	return true
}

// StrokeUndo removes the last committed stroke. It returns the removed stroke id and false when
// the sender is not the active Drawing Describer, a stroke is in progress, or the buffer is empty.
func (r *Registry) StrokeUndo(gameID, playerID string) (string, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists || !game.requireDrawingDescriber(playerID) {
		return "", false
	}
	if game.LiveStroke != nil || len(game.Strokes) == 0 {
		return "", false
	}
	last := len(game.Strokes) - 1
	id := game.Strokes[last].ID
	game.Strokes = game.Strokes[:last]
	return id, true
}
