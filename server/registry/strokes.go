package registry

import (
	"github.com/dasdy/hat-game/server/domain"
)

// Drawing-canvas stroke commands (issue 11, ADR 0005). Each is a thin guarded wrapper over the
// per-Entry buffer in domain/canvas.go: drawingMutate takes the registry write lock and rejects
// anyone who is not the active Drawing Describer, then the model applies the change. The return
// value tells the hub whether to relay -- strokes never enter the sequenced event log.

// StrokeStart opens a new stroke in the canvas buffer. It returns false (no relay) when the sender
// is not the active Drawing Describer.
func (r *Registry) StrokeStart(gameID, playerID string, incoming domain.CanvasStroke) bool {
	accepted, _ := drawingMutate(r, gameID, playerID, func(game *domain.Game) (bool, bool) {
		if game.BufferAtCap() {
			return false, false
		}
		incoming.Tool = domain.StrokeToolOrPen(incoming.Tool)
		next := incoming
		game.LiveStroke = &next
		return true, true
	})
	return accepted
}

// StrokePoints appends samples to the in-progress stroke under flood protection. It returns the
// points to relay (nil when rejected or nothing new after coalescing).
func (r *Registry) StrokePoints(gameID, playerID, strokeID string, points []domain.StrokePoint) []domain.StrokePoint {
	relay, accepted := drawingMutate(r, gameID, playerID, func(game *domain.Game) ([]domain.StrokePoint, bool) {
		if game.LiveStroke == nil || game.LiveStroke.ID != strokeID {
			return nil, false
		}
		return game.AppendStrokePoints(points, r.now()), true
	})
	if !accepted {
		return nil
	}
	return relay
}

// StrokeEnd commits the in-progress stroke to the completed buffer. It returns false when the
// sender is not the active Drawing Describer or no matching stroke is open.
func (r *Registry) StrokeEnd(gameID, playerID, strokeID string) bool {
	accepted, _ := drawingMutate(r, gameID, playerID, func(game *domain.Game) (bool, bool) {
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
func (r *Registry) StrokeFill(gameID, playerID string, incoming domain.CanvasStroke) bool {
	accepted, _ := drawingMutate(r, gameID, playerID, func(game *domain.Game) (bool, bool) {
		if game.LiveStroke != nil || game.BufferAtCap() {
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
	accepted, _ := drawingMutate(r, gameID, playerID, func(game *domain.Game) (bool, bool) {
		if len(game.Strokes) == 0 && game.LiveStroke == nil {
			return false, false
		}
		game.ClearStrokes()
		return true, true
	})
	return accepted
}

// StrokeUndo removes the last committed stroke. It returns the removed stroke id and false when
// the sender is not the active Drawing Describer, a stroke is in progress, or the buffer is empty.
func (r *Registry) StrokeUndo(gameID, playerID string) (string, bool) {
	return drawingMutate(r, gameID, playerID, func(game *domain.Game) (string, bool) {
		if game.LiveStroke != nil || len(game.Strokes) == 0 {
			return "", false
		}
		last := len(game.Strokes) - 1
		id := game.Strokes[last].ID
		game.Strokes = game.Strokes[:last]
		return id, true
	})
}
