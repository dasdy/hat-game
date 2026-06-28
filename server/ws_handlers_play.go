package main

import (
	"encoding/json"
	"errors"
	"strings"
)

func (h *Hub) handleSubmitEntry(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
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
	result, err := registry.SubmitEntry(gameID, playerID, body.Text)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	scope, ok := registry.ScopeOf(gameID)
	if !ok {
		return // Game reaped between the submit and the broadcast; nothing to fan out.
	}
	h.scopedBroadcast(gameID, eventEntrySubmitted, &scope, func(view RecipientView) any {
		payload := map[string]any{
			"playerId": playerID,
			"count":    result.Count,
			"done":     result.Done,
		}
		if view.RecipientPlayerID == playerID {
			payload["entry"] = entryWire{ID: result.EntryID, Text: strings.TrimSpace(body.Text)}
		}
		return payload
	})
}

func (h *Hub) handleStartPlay(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if _, ok := h.requireHost(registry, gameID, conn); !ok {
		return
	}
	result, err := registry.StartPlay(gameID)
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
func (h *Hub) handleStartNextRound(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	payload, err := registry.StartNextRound(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.RoundStarted(roundTransition{GameID: gameID, Payload: payload})
}

func (h *Hub) handleStartTurn(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	result, err := registry.StartTurn(gameID, playerID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.scopedBroadcast(gameID, eventTurnStarted, nil, func(view RecipientView) any {
		var entry *entryWire
		if result.Entry.ID != "" {
			entry = &result.Entry
		}
		return turnEventPayload(result.Turn, result.HatSize, nil, 0, entry, playerID, view)
	})
}

// handleGotIt scores the in-hand Entry and draws the next. While the Turn continues it fans out
// entryGuessed (the next Entry reaching the Describer only). When the Hat is empty but Penalty hold
// remains, the Turn ends immediately (turnEnded). When the Hat empties entirely the Round is
// complete: a non-final Round fans out roundEnded (the scoreboard intermission); the final Round
// finishes the Game and fans out the stage change with the final scoreboard.
func (h *Hub) handleGotIt(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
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
	result, err := registry.GotIt(gameID, playerID, guesserID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.GotItScored(gameID, playerID, result)
}

// handlePenalty marks the in-hand Entry as a Penalty. While the Turn continues it fans out
// entryPenalized (the next Entry reaching the Describer only). When the Hat is empty but Penalty
// hold remains, the Turn ends immediately (turnEnded). When the Hat empties entirely the Round is
// complete: a non-final Round fans out roundEnded; the final Round finishes the Game.
func (h *Hub) handlePenalty(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	hatSize := 0
	hasEntry := false
	if game := registry.Get(gameID); game != nil {
		hatSize = len(game.Hat)
		hasEntry = game.TurnActive && game.CurrentEntry != nil
	}
	logPenaltyReceived(gameID, playerID, hatSize, hasEntry)
	result, err := registry.Penalty(gameID, playerID)
	if err != nil {
		var cmdErr commandError
		if errors.As(err, &cmdErr) {
			h.sendError(gameID, conn, cmdErr.Code, "penalty")
			return
		}
		logger.Error("unexpected command failure", "game_id", gameID, "command", "penalty", "err", err)
		h.sendError(gameID, conn, "COMMAND_FAILED", "penalty")
		return
	}
	penaltyHoldSize := 0
	if game := registry.Get(gameID); game != nil {
		penaltyHoldSize = len(game.PenaltyHold)
	}
	logPenaltyApplied(gameID, playerID, result.Boundary, result.HatSize, penaltyHoldSize)
	h.PenaltyScored(gameID, playerID, result)
}

func (h *Hub) handleConfirmTurnRecap(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	result, err := registry.ConfirmTurnRecap(gameID, playerID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.RecapConfirmed(recapConfirmTransition{
		GameID:  gameID,
		Result:  result,
		Payload: recapConfirmPayload(result),
	})
}

func (h *Hub) handleReviseTurnOutcome(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	var body reviseTurnOutcomeCmd
	if !h.decodePayload(gameID, conn, payload, &body) {
		return
	}
	playerID := conn.recipientPlayerID()
	result, err := registry.ReviseTurnOutcome(gameID, playerID, body.Revisions)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	scope, ok := registry.ScopeOf(gameID)
	if !ok {
		return
	}
	h.scopedBroadcast(gameID, eventTurnRecapRevised, &scope, func(view RecipientView) any {
		payload := map[string]any{
			"reason":         result.Reason,
			"turn":           result.Turn,
			"scores":         result.Scores,
			"hatSize":        result.HatSize,
			"turnScore":      result.TurnScore,
			"wordsReturning": result.WordsReturning,
			"recapDeadline":  result.RecapDeadline,
		}
		if view.RecipientPlayerID == playerID && len(result.Log) > 0 {
			payload["log"] = result.Log
		}
		return payload
	})
}

// turnEventPayload builds a per-recipient Turn event body.
// (mirroring the snapshot) only when this recipient is the Describer (describerID), upholding the
// Entry-secrecy invariant (ADR 0002); everyone else gets the Turn without it. The turn argument
// is taken by value, so attaching the Entry mutates only this recipient's copy. A nil scores map
// is omitted (turnStarted carries no score change).
func turnEventPayload(
	turn turnWire,
	hatSize int,
	scores map[string]int,
	turnScore int,
	entry *entryWire,
	describerID string,
	view RecipientView,
) any {
	if entry != nil && view.RecipientPlayerID != "" && view.RecipientPlayerID == describerID {
		turn.Entry = entry
	}
	payload := map[string]any{"turn": turn, "hatSize": hatSize, "turnScore": turnScore}
	if scores != nil {
		payload["scores"] = scores
	}
	return payload
}

// handleStrokeStart, handleStrokePoints, and handleStrokeEnd relay one Drawing-canvas frame from
// the Describer to every other client and fold it into the per-Entry buffer (ADR 0005). A frame
// the server rejects (not the active Drawing Describer, or a stale stroke id) is silently dropped:
// the canvas is a high-frequency best-effort channel, so it never answers with an error code.
func (h *Hub) handleStrokeStart(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body strokeStartCmd
	if !h.requireJoinedPayload(gameID, conn, payload, &body) {
		return
	}
	stroke := strokeWire{
		ID: body.ID, Tool: body.Tool, Color: body.Color, Width: body.Width,
		Points: []strokePoint{body.Point},
	}
	if !registry.StrokeStart(gameID, conn.recipientPlayerID(), stroke) {
		return
	}
	relay := map[string]any{
		"id":    body.ID,
		"color": body.Color,
		"width": body.Width,
		"point": body.Point,
	}
	if body.Tool != "" {
		relay["tool"] = body.Tool
	}
	h.relayStroke(gameID, conn, eventStrokeStarted, relay)
}

func (h *Hub) handleStrokePoints(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body strokePointsCmd
	if !h.requireJoinedPayload(gameID, conn, payload, &body) {
		return
	}
	logStrokeTraffic(gameID, "inbound", len(body.Points), len(payload))
	relayPts := registry.StrokePoints(gameID, conn.recipientPlayerID(), body.ID, body.Points)
	if len(relayPts) == 0 {
		return
	}
	h.relayStroke(gameID, conn, eventStrokePoints, map[string]any{"id": body.ID, "points": relayPts})
}

func (h *Hub) handleStrokeEnd(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body strokeEndCmd
	if !h.requireJoinedPayload(gameID, conn, payload, &body) {
		return
	}
	if !registry.StrokeEnd(gameID, conn.recipientPlayerID(), body.ID) {
		return
	}
	h.relayStroke(gameID, conn, eventStrokeEnded, map[string]any{"id": body.ID})
}

func (h *Hub) handleStrokeFill(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body strokeFillCmd
	if !h.requireJoinedPayload(gameID, conn, payload, &body) {
		return
	}
	stroke := strokeWire{
		ID:     body.ID,
		Color:  body.Color,
		Points: []strokePoint{body.Point},
	}
	if !registry.StrokeFill(gameID, conn.recipientPlayerID(), stroke) {
		return
	}
	h.relayStroke(gameID, conn, eventStrokeFilled, map[string]any{
		"id":    body.ID,
		"color": body.Color,
		"point": body.Point,
		"tool":  "fill",
	})
}

func (h *Hub) handleStrokeUndo(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	strokeID, ok := registry.StrokeUndo(gameID, conn.recipientPlayerID())
	if !ok {
		return
	}
	h.relayStroke(gameID, conn, eventStrokeUndone, map[string]any{"id": strokeID})
}

func (h *Hub) handleStrokeClear(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	if !registry.StrokeClear(gameID, conn.recipientPlayerID()) {
		return
	}
	h.relayStroke(gameID, conn, eventStrokeCleared, map[string]any{})
}
