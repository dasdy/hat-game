package registry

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
	// strokeMinDistance is the normalized Euclidean ε for server-side dedup (mirrors the frontend
	// min-distance compression, issue 36). Sub-ε samples are dropped on ingest before the bucket.
	strokeMinDistance = 0.002
	// maxEntryStrokes bounds how many strokes the per-Entry buffer holds (committed + fills). A
	// Describer drawing normally stays far under this; the cap keeps a stuck or abusive client from
	// growing the buffer without bound (issue 61). Over-cap strokes are dropped silently — the
	// canvas is a best-effort channel, so there is no error code (ADR 0005).
	maxEntryStrokes = 2000
	// maxEntryStrokePoints bounds the total sampled points across the whole per-Entry buffer
	// (committed strokes plus the in-progress one), capping worst-case memory from one huge stroke.
	maxEntryStrokePoints = 20000
	// minStrokeWidth and maxStrokeWidth bound the relayed pen width. The server does not police
	// drawing content (honor-system, ADR 0003), but it clamps this wire param so a client cannot
	// request a canvas-filling brush on every other client's renderer (issue 61).
	minStrokeWidth = 1.0
	maxStrokeWidth = 64.0
)

// StrokePoint is one sample of a stroke in canvas-normalized [0,1] coordinates, so a stroke
// replays correctly on canvases of any pixel size. It is the domain sample; StrokePointWire
// (wire.go) is its JSON shape.
type StrokePoint struct {
	X float64
	Y float64
}

// CanvasStroke is one stroke in the per-Entry drawing buffer: a stable id, tool, pen color and
// width, and the sampled path. Tool defaults to "pen" when empty (issue 11 snapshots omit it).
//
// This is domain state, not a DTO: the Game owns the live canvas (ADR 0005) and StrokeWire
// (wire.go) is the JSON projection of it. They were one JSON-tagged struct until issue 89 --
// the Game literally stored its canvas as the wire payload -- so the mapping is deliberately
// explicit even though the field names still line up.
type CanvasStroke struct {
	ID     string
	Tool   string
	Color  string
	Width  float64
	Points []StrokePoint
}

func strokeToolOrPen(tool string) string {
	if tool == "" {
		return "pen"
	}
	return tool
}

func isHexDigit(c byte) bool {
	switch {
	case c >= '0' && c <= '9', c >= 'a' && c <= 'f', c >= 'A' && c <= 'F':
		return true
	default:
		return false
	}
}

// isHexColor reports whether s is a #rgb or #rrggbb hex color. It is the wire-param check behind
// NormalizeStrokeColor; content (what is drawn) stays honor-system (ADR 0003).
func isHexColor(s string) bool {
	if (len(s) != 4 && len(s) != 7) || s[0] != '#' {
		return false
	}
	for i := 1; i < len(s); i++ {
		if !isHexDigit(s[i]) {
			return false
		}
	}
	return true
}

// NormalizeStrokeColor returns color unchanged when it is a valid hex string, else black, so a
// malformed value never reaches other clients' canvas renderers (issue 61).
func NormalizeStrokeColor(color string) string {
	if isHexColor(color) {
		return color
	}
	return "#000000"
}

// ClampStrokeWidth bounds pen width to a sane range (see minStrokeWidth/maxStrokeWidth).
func ClampStrokeWidth(width float64) float64 {
	if math.IsNaN(width) || width < minStrokeWidth {
		return minStrokeWidth
	}
	if width > maxStrokeWidth {
		return maxStrokeWidth
	}
	return width
}

// bufferPointCount totals the sampled points across the per-Entry buffer (committed strokes plus
// the in-progress one). It is the memory measure the point cap bounds. Caller holds the lock.
func (g *Game) bufferPointCount() int {
	return g.committedBufferPointCount() + g.liveStrokePointCount()
}

// committedBufferPointCount totals sampled points across committed strokes only (excludes the
// in-progress LiveStroke). Used for drawing-complexity telemetry at word boundaries.
func (g *Game) committedBufferPointCount() int {
	total := 0
	for i := range g.Strokes {
		total += len(g.Strokes[i].Points)
	}
	return total
}

func (g *Game) liveStrokePointCount() int {
	if g.LiveStroke == nil {
		return 0
	}
	return len(g.LiveStroke.Points)
}

// bufferAtCap reports whether the per-Entry buffer has hit either the stroke-count or point cap, so
// no new stroke should open. Caller holds the lock.
func (g *Game) bufferAtCap() bool {
	return len(g.Strokes) >= maxEntryStrokes || g.bufferPointCount() >= maxEntryStrokePoints
}

// clearStrokes wipes the canvas buffer for the current Entry. It is called wherever the in-hand
// Entry changes or leaves play (drawEntry, readyNextDescriber, finish), so the buffer lifecycle
// rides the Entry lifecycle with no separate bookkeeping. The caller must hold the registry lock.
func (g *Game) clearStrokes() {
	g.Strokes = nil
	g.LiveStroke = nil
	g.StrokePointTokens = strokePointBurst
	g.StrokePointLastRefill = time.Time{}
}

// canvasStrokes returns the completed strokes plus the in-progress one (if any), so a reconnect
// snapshot rebuilds the canvas exactly as the live clients see it. The caller must hold the
// registry lock.
func (g *Game) canvasStrokes() []CanvasStroke {
	out := make([]CanvasStroke, 0, len(g.Strokes)+1)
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
		g.Round == DrawingRound &&
		g.Round2Mode == Round2ModeDrawing &&
		g.InTurnProgress() &&
		playerID != "" &&
		playerID == g.DescriberID
}

func (g *Game) refillStrokeTokens(now time.Time) {
	if g.StrokePointLastRefill.IsZero() {
		g.StrokePointLastRefill = now
		g.StrokePointTokens = strokePointBurst
		return
	}
	elapsed := now.Sub(g.StrokePointLastRefill).Seconds()
	g.StrokePointLastRefill = now
	g.StrokePointTokens += elapsed * strokePointRate
	if g.StrokePointTokens > strokePointBurst {
		g.StrokePointTokens = strokePointBurst
	}
}

// consumeStrokePoints deducts up to n tokens and returns how many point samples may be accepted.
func (g *Game) consumeStrokePoints(pointCount int, now time.Time) int {
	if pointCount <= 0 {
		return 0
	}
	g.refillStrokeTokens(now)
	granted := min(int(g.StrokePointTokens), pointCount)
	g.StrokePointTokens -= float64(granted)
	return granted
}

func pointsEqual(a, b StrokePoint) bool {
	return a.X == b.X && a.Y == b.Y
}

func strokeDistance(a, b StrokePoint) float64 {
	dx := a.X - b.X
	dy := a.Y - b.Y
	return math.Hypot(dx, dy)
}

func filterStrokePointsForBuffer(points []StrokePoint, lastStored *StrokePoint, minDistance float64) []StrokePoint {
	if len(points) == 0 {
		return nil
	}
	out := make([]StrokePoint, 0, len(points))
	var cursor *StrokePoint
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
func (g *Game) filterIncomingStrokePoints(points []StrokePoint) []StrokePoint {
	var last *StrokePoint
	if n := len(g.LiveStroke.Points); n > 0 {
		last = &g.LiveStroke.Points[n-1]
	}
	return filterStrokePointsForBuffer(points, last, strokeMinDistance)
}

// appendStrokePoints folds incoming samples into LiveStroke under the token bucket. It returns the
// subset to relay (may be smaller than the input when throttled, or a single coalesced point).
func (g *Game) appendStrokePoints(points []StrokePoint, now time.Time) []StrokePoint {
	if len(points) == 0 || g.LiveStroke == nil {
		return nil
	}
	points = g.filterIncomingStrokePoints(points)
	if len(points) == 0 {
		return nil
	}
	granted := g.consumeStrokePoints(len(points), now)
	// Stop growing the buffer once it nears the point cap. The coalesce paths below then update the
	// last sample in place so the stroke still tracks the pointer without leaking memory.
	budget := max(maxEntryStrokePoints-g.bufferPointCount(), 0)
	granted = min(granted, budget)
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
		return []StrokePoint{last}
	}
	prev := g.LiveStroke.Points[len(g.LiveStroke.Points)-1]
	g.LiveStroke.Points[len(g.LiveStroke.Points)-1] = last
	if pointsEqual(prev, last) {
		return nil
	}
	return []StrokePoint{last}
}

// StrokeStart opens a new stroke in the canvas buffer. It returns false (no relay) when the sender
// is not the active Drawing Describer.
func (r *Registry) StrokeStart(gameID, playerID string, incoming CanvasStroke) bool {
	accepted, _ := drawingMutate(r, gameID, playerID, func(game *Game) (bool, bool) {
		if game.bufferAtCap() {
			return false, false
		}
		incoming.Tool = strokeToolOrPen(incoming.Tool)
		next := incoming
		game.LiveStroke = &next
		return true, true
	})
	return accepted
}

// StrokePoints appends samples to the in-progress stroke under flood protection. It returns the
// points to relay (nil when rejected or nothing new after coalescing).
func (r *Registry) StrokePoints(gameID, playerID, strokeID string, points []StrokePoint) []StrokePoint {
	relay, accepted := drawingMutate(r, gameID, playerID, func(game *Game) ([]StrokePoint, bool) {
		if game.LiveStroke == nil || game.LiveStroke.ID != strokeID {
			return nil, false
		}
		return game.appendStrokePoints(points, r.now()), true
	})
	if !accepted {
		return nil
	}
	return relay
}

// StrokeEnd commits the in-progress stroke to the completed buffer. It returns false when the
// sender is not the active Drawing Describer or no matching stroke is open.
func (r *Registry) StrokeEnd(gameID, playerID, strokeID string) bool {
	accepted, _ := drawingMutate(r, gameID, playerID, func(game *Game) (bool, bool) {
		if game.LiveStroke == nil || game.LiveStroke.ID != strokeID {
			return false, false
		}
		game.Strokes = append(game.Strokes, *game.LiveStroke)
		game.LiveStroke = nil
		return true, true
	})
	return accepted
}

// StrokeFill commits an atomic fill stroke directly to the buffer. It returns false when the
// sender is not the active Drawing Describer or a stroke is still in progress.
func (r *Registry) StrokeFill(gameID, playerID string, incoming CanvasStroke) bool {
	accepted, _ := drawingMutate(r, gameID, playerID, func(game *Game) (bool, bool) {
		if game.LiveStroke != nil || game.bufferAtCap() {
			return false, false
		}
		incoming.Tool = "fill"
		game.Strokes = append(game.Strokes, incoming)
		return true, true
	})
	return accepted
}

// StrokeClear wipes the canvas buffer for the current Entry. It returns false when the sender is
// not the active Drawing Describer or the buffer is already empty.
func (r *Registry) StrokeClear(gameID, playerID string) bool {
	accepted, _ := drawingMutate(r, gameID, playerID, func(game *Game) (bool, bool) {
		if len(game.Strokes) == 0 && game.LiveStroke == nil {
			return false, false
		}
		game.clearStrokes()
		return true, true
	})
	return accepted
}

// StrokeUndo removes the last committed stroke. It returns the removed stroke id and false when
// the sender is not the active Drawing Describer, a stroke is in progress, or the buffer is empty.
func (r *Registry) StrokeUndo(gameID, playerID string) (string, bool) {
	return drawingMutate(r, gameID, playerID, func(game *Game) (string, bool) {
		if game.LiveStroke != nil || len(game.Strokes) == 0 {
			return "", false
		}
		last := len(game.Strokes) - 1
		id := game.Strokes[last].ID
		game.Strokes = game.Strokes[:last]
		return id, true
	})
}
