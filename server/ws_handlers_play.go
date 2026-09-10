package main

import (
	"encoding/json"
	"strings"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/internal/logging"
	"github.com/dasdy/hat-game/server/registry"
)

func (h *Hub) handleSubmitEntry(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	if !mayExecuteAsPlayer(conn, playerID) {
		h.sendError(gameID, conn, "NOT_YOUR_PLAYER")
		return
	}
	var body submitEntryCmd
	if !h.decodePayload(gameID, conn, payload, &body) {
		return
	}
	result, err := reg.SubmitEntry(gameID, playerID, body.Text)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	scope, ok := reg.ScopeOf(gameID)
	if !ok {
		return // Game reaped between the submit and the broadcast; nothing to fan out.
	}
	// scopeEventPayload is the single authoritative gate for the author-private `entry` (ADR
	// 0002/0012): it strips it for every recipient whose id is not the author, so this payload
	// carries the Entry unconditionally and never re-scopes it here.
	full := map[string]any{
		"playerId": playerID,
		"count":    result.Count,
		"done":     result.Done,
		"entry":    registry.EntryWire{ID: result.EntryID, Text: strings.TrimSpace(body.Text)},
	}
	h.scopedBroadcast(gameID, eventEntrySubmitted, &scope, func(registry.RecipientView) any { return full })
}

func (h *Hub) handleEditEntry(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	if !mayExecuteAsPlayer(conn, playerID) {
		h.sendError(gameID, conn, "NOT_YOUR_PLAYER")
		return
	}
	var body editEntryCmd
	if !h.decodePayload(gameID, conn, payload, &body) {
		return
	}
	result, err := reg.EditEntry(gameID, playerID, body.ID, body.Text)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	scope, ok := reg.ScopeOf(gameID)
	if !ok {
		return // Game reaped between the edit and the broadcast; nothing to fan out.
	}
	// Like eventEntrySubmitted, the author-private `entry` is carried unconditionally and stripped
	// for non-authors by scopeEventPayload (ADR 0002/0012).
	full := map[string]any{
		"playerId": playerID,
		"count":    result.Count,
		"done":     result.Done,
		"entry":    registry.EntryWire{ID: result.EntryID, Text: result.Text},
	}
	h.scopedBroadcast(gameID, eventEntryEdited, &scope, func(registry.RecipientView) any { return full })
}

func (h *Hub) handleRemoveEntry(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	if !mayExecuteAsPlayer(conn, playerID) {
		h.sendError(gameID, conn, "NOT_YOUR_PLAYER")
		return
	}
	var body removeEntryCmd
	if !h.decodePayload(gameID, conn, payload, &body) {
		return
	}
	result, err := reg.RemoveEntry(gameID, playerID, body.ID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	scope, ok := reg.ScopeOf(gameID)
	if !ok {
		return // Game reaped between the remove and the broadcast; nothing to fan out.
	}
	// Carries only the opaque Entry id (not secret text) plus recomputed progress; broadcast to all.
	full := map[string]any{
		"playerId": playerID,
		"id":       body.ID,
		"count":    result.Count,
		"done":     result.Done,
	}
	h.scopedBroadcast(gameID, eventEntryRemoved, &scope, func(registry.RecipientView) any { return full })
}

func (h *Hub) handleStartPlay(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireHost(reg, gameID, conn) {
		return
	}
	result, err := reg.StartPlay(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	// The opening Turn is awaiting Start, so it carries no Entry and is safe to broadcast to all.
	h.broadcast(gameID, eventStageChanged, map[string]any{
		"stage":   result.Stage,
		"hatSize": result.HatSize,
		"round":   result.Round,
		"scores":  result.Scores,
		"turn":    result.Turn,
	})
}

// handleStartTurn begins the active Describer's Turn. The drawn Entry rides the turnStarted
// event to the Describer alone (ADR 0002); every other recipient gets the Turn without it.
func (h *Hub) handleStartNextRound(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	payload, err := reg.StartNextRound(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.events.RoundStarted(registry.RoundTransition{GameID: gameID, Payload: payload})
}

func (h *Hub) handleStartTurn(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	result, err := reg.StartTurn(gameID, playerID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	scope, ok := reg.ScopeOf(gameID)
	if !ok {
		return
	}
	h.scopedBroadcast(gameID, eventTurnStarted, &scope, func(view registry.RecipientView) any {
		var entry *registry.EntryWire
		if result.Entry.ID != "" {
			entry = &result.Entry
		}
		return turnEventPayload(result.Turn, result.HatSize, nil, 0, entry, "", view)
	})
}

// handleGotIt scores the in-hand Entry and draws the next. While the Turn continues it fans out
// entryGuessed (the next Entry reaching the Describer only). When the Hat is empty but Penalty hold
// remains, the Turn ends immediately (turnEnded). When the Hat empties entirely the Round is
// complete: a non-final Round fans out roundEnded (the scoreboard intermission); the final Round
// finishes the Game and fans out the stage change with the final scoreboard.
func (h *Hub) handleGotIt(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	// The Guesser credit rides the payload in Free-for-all; Teams sends "gotIt" with no payload.
	guesserID := ""
	if len(payload) > 0 {
		var body gotItCmd
		if err := json.Unmarshal(payload, &body); err != nil {
			h.sendError(gameID, conn, "BAD_COMMAND")
			return
		}
		guesserID = body.GuesserID
	}
	playerID := conn.recipientPlayerID()
	result, err := reg.GotIt(gameID, playerID, guesserID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	scope, ok := reg.ScopeOf(gameID)
	if !ok {
		return
	}
	h.events.GotItScored(gameID, playerID, result, scope)
}

// handlePenalty marks the in-hand Entry as a Penalty. While the Turn continues it fans out
// entryPenalized (the next Entry reaching the Describer only). When the Hat is empty but Penalty
// hold remains, the Turn ends immediately (turnEnded). When the Hat empties entirely the Round is
// complete: a non-final Round fans out roundEnded; the final Round finishes the Game.
func (h *Hub) handlePenalty(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	hatSize := 0
	hasEntry := false
	if peekHat, peekEntry, ok := reg.PenaltyContext(gameID); ok {
		hatSize = peekHat
		hasEntry = peekEntry
	}
	logging.PenaltyReceived(gameID, playerID, hatSize, hasEntry)
	result, err := reg.Penalty(gameID, playerID)
	if err != nil {
		if code, ok := domain.ErrorCode(err); ok {
			h.sendError(gameID, conn, code, "penalty")
			return
		}
		logging.Current().Error("unexpected command failure", "game_id", gameID, "command", "penalty", "err", err)
		h.sendError(gameID, conn, "COMMAND_FAILED", "penalty")
		return
	}
	logging.PenaltyApplied(gameID, playerID, result.Boundary.String(), result.HatSize, result.PenaltyHoldSize)
	scope, ok := reg.ScopeOf(gameID)
	if !ok {
		return
	}
	h.events.PenaltyScored(gameID, playerID, result, scope)
}

func (h *Hub) handleConfirmTurnRecap(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	result, err := reg.ConfirmTurnRecap(gameID, playerID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.events.RecapConfirmed(registry.RecapConfirmTransition{
		GameID:  gameID,
		Result:  result,
		Payload: registry.RecapConfirmPayload(result),
	})
}

func (h *Hub) handleReviseTurnOutcome(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	var body reviseTurnOutcomeCmd
	if !h.decodePayload(gameID, conn, payload, &body) {
		return
	}
	playerID := conn.recipientPlayerID()
	result, err := reg.ReviseTurnOutcome(gameID, playerID, turnRevisionsFromWire(body.Revisions))
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	scope, ok := reg.ScopeOf(gameID)
	if !ok {
		return
	}
	// scopeEventPayload is the single authoritative gate for the Describer-only recap `log` (ADR
	// 0002/0010): it strips it for every non-Describer recipient, so this payload carries the log
	// unconditionally and never re-scopes it here.
	full := map[string]any{
		"reason":         result.Reason,
		"turn":           result.Turn,
		"scores":         result.Scores,
		"hatSize":        result.HatSize,
		"turnScore":      result.TurnScore,
		"wordsReturning": result.WordsReturning,
		"recapDeadline":  result.RecapDeadline,
	}
	if len(result.Log) > 0 {
		full["log"] = result.Log
	}
	h.scopedBroadcast(gameID, eventTurnRecapRevised, &scope, func(registry.RecipientView) any { return full })
}

// turnEventPayload builds a per-recipient Turn event body.
// The Entry overlay is attached only for PerspectiveDescriber (ADR 0002). The turn argument is
// taken by value, so attaching the Entry mutates only this recipient's copy. A nil scores map
// is omitted (turnStarted carries no score change).
func turnEventPayload(
	turn registry.TurnWire,
	hatSize int,
	scores map[string]int,
	turnScore int,
	entry *registry.EntryWire,
	guessedText string,
	view registry.RecipientView,
) any {
	if entry != nil && view.Perspective == registry.PerspectiveDescriber {
		turn.Entry = entry
	}
	payload := map[string]any{"turn": turn, "hatSize": hatSize, "turnScore": turnScore}
	if scores != nil {
		payload["scores"] = scores
	}
	// guessedText is the just-guessed (already revealed) Entry text on entryGuessed — public to every
	// recipient (issue 73, ADR 0002). Empty on turnStarted and entryPenalized, so it is omitted there.
	if guessedText != "" {
		payload["guessedText"] = guessedText
	}
	return payload
}

// handleStrokeStart, handleStrokePoints, and handleStrokeEnd relay one Drawing-canvas frame from
// the Describer to every other client and fold it into the per-Entry buffer (ADR 0005). A frame
// the server rejects (not the active Drawing Describer, or a stale stroke id) is silently dropped:
// the canvas is a high-frequency best-effort channel, so it never answers with an error code.
func (h *Hub) handleStrokeStart(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body strokeStartCmd
	if !h.requireJoinedPayload(gameID, conn, payload, &body) {
		return
	}
	color := domain.NormalizeStrokeColor(body.Color)
	width := domain.ClampStrokeWidth(body.Width)
	stroke := domain.CanvasStroke{
		ID: body.ID, Tool: body.Tool, Color: color, Width: width,
		Points: registry.StrokePointsFromWire([]registry.StrokePointWire{body.Point}),
	}
	if !reg.StrokeStart(gameID, conn.recipientPlayerID(), stroke) {
		return
	}
	relay := map[string]any{
		"id":    body.ID,
		"color": color,
		"width": width,
		"point": body.Point,
	}
	if body.Tool != "" {
		relay["tool"] = body.Tool
	}
	h.relayStroke(gameID, conn, eventStrokeStarted, relay)
}

func (h *Hub) handleStrokePoints(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body strokePointsCmd
	if !h.requireJoinedPayload(gameID, conn, payload, &body) {
		return
	}
	logging.StrokeTraffic(gameID, "inbound", len(body.Points), len(payload))
	relayPts := reg.StrokePoints(gameID, conn.recipientPlayerID(), body.ID, registry.StrokePointsFromWire(body.Points))
	if len(relayPts) == 0 {
		return
	}
	h.relayStroke(gameID, conn, eventStrokePoints, map[string]any{
		"id":     body.ID,
		"points": registry.StrokePointsToWire(relayPts),
	})
}

func (h *Hub) handleStrokeEnd(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body strokeEndCmd
	if !h.requireJoinedPayload(gameID, conn, payload, &body) {
		return
	}
	if !reg.StrokeEnd(gameID, conn.recipientPlayerID(), body.ID) {
		return
	}
	h.relayStroke(gameID, conn, eventStrokeEnded, map[string]any{"id": body.ID})
}

func (h *Hub) handleStrokeFill(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body strokeFillCmd
	if !h.requireJoinedPayload(gameID, conn, payload, &body) {
		return
	}
	color := domain.NormalizeStrokeColor(body.Color)
	stroke := domain.CanvasStroke{
		ID:     body.ID,
		Color:  color,
		Points: registry.StrokePointsFromWire([]registry.StrokePointWire{body.Point}),
	}
	if !reg.StrokeFill(gameID, conn.recipientPlayerID(), stroke) {
		return
	}
	h.relayStroke(gameID, conn, eventStrokeFilled, map[string]any{
		"id":    body.ID,
		"color": color,
		"point": body.Point,
		"tool":  "fill",
	})
}

func (h *Hub) handleStrokeUndo(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	strokeID, ok := reg.StrokeUndo(gameID, conn.recipientPlayerID())
	if !ok {
		return
	}
	h.relayStroke(gameID, conn, eventStrokeUndone, map[string]any{"id": strokeID})
}

func (h *Hub) handleStrokeClear(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	if !reg.StrokeClear(gameID, conn.recipientPlayerID()) {
		return
	}
	h.relayStroke(gameID, conn, eventStrokeCleared, map[string]any{})
}
