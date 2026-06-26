package main

// Drawing-canvas stroke relay and per-Entry buffer (issue 11, ADR 0005). Strokes are a parallel,
// non-sequenced channel on the existing WebSocket: the server relays them Describer → all other
// clients in real time and holds a per-Entry buffer so a reconnecting client rebuilds the canvas
// from the scoped snapshot. Strokes never enter the sequenced domain event log, and the server
// does not inspect their content (drawing rules are honor-system, ADR 0003).

// strokePoint is one sample of a stroke in canvas-normalized [0,1] coordinates, so a stroke
// replays correctly on canvases of any pixel size.
type strokePoint struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// strokeWire is one pen stroke: a stable id, the pen color and width, and the sampled path.
type strokeWire struct {
	ID     string        `json:"id"`
	Color  string        `json:"color"`
	Width  float64       `json:"width"`
	Points []strokePoint `json:"points"`
}

// clearStrokes wipes the canvas buffer for the current Entry. It is called wherever the in-hand
// Entry changes or leaves play (drawEntry, readyNextDescriber, finish), so the buffer lifecycle
// rides the Entry lifecycle with no separate bookkeeping. The caller must hold the registry lock.
func (g *Game) clearStrokes() {
	g.Strokes = nil
	g.LiveStroke = nil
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
		g.TurnActive &&
		playerID != "" &&
		playerID == g.DescriberID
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
	next := stroke
	game.LiveStroke = &next
	return true
}

// StrokePoints appends samples to the in-progress stroke. It returns false when the sender is not
// the active Drawing Describer or no matching stroke is open (a stale or out-of-order frame).
func (r *Registry) StrokePoints(gameID, playerID, strokeID string, points []strokePoint) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists || !game.requireDrawingDescriber(playerID) {
		return false
	}
	if game.LiveStroke == nil || game.LiveStroke.ID != strokeID {
		return false
	}
	game.LiveStroke.Points = append(game.LiveStroke.Points, points...)
	return true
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
