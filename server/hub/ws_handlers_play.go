package hub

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
	// ScopeEventPayload is the single authoritative gate for the author-private Entry (ADR
	// 0002/0012): it clears it for every recipient who is not the author, so this payload
	// carries the Entry unconditionally and never re-scopes it here.
	full := registry.EntryProgressWire{
		PlayerID: playerID,
		Count:    result.Count,
		Done:     result.Done,
		Entry:    &registry.EntryWire{ID: result.EntryID, Text: strings.TrimSpace(body.Text)},
	}
	h.scopedBroadcast(gameID, result.Seq, eventEntrySubmitted, &scope, func(registry.RecipientView) any { return full })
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
	// Like eventEntrySubmitted, the author-private Entry is carried unconditionally and cleared
	// for non-authors by ScopeEventPayload (ADR 0002/0012).
	full := registry.EntryProgressWire{
		PlayerID: playerID,
		Count:    result.Count,
		Done:     result.Done,
		Entry:    &registry.EntryWire{ID: result.EntryID, Text: result.Text},
	}
	h.scopedBroadcast(gameID, result.Seq, eventEntryEdited, &scope, func(registry.RecipientView) any { return full })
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
	full := registry.EntryRemovedWire{
		PlayerID: playerID,
		ID:       body.ID,
		Count:    result.Count,
		Done:     result.Done,
	}
	h.scopedBroadcast(gameID, result.Seq, eventEntryRemoved, &scope, func(registry.RecipientView) any { return full })
}

func (h *Hub) handleStartPlay(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	hostID, ok := h.requireHost(reg, gameID, conn)
	if !ok {
		return
	}
	result, err := reg.StartPlay(gameID, hostID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	// The opening Turn is awaiting Start, so it carries no Entry and is safe to broadcast to all.
	h.broadcast(gameID, result.Seq, eventStageChanged, registry.StageChangedWire{
		Stage:   result.Stage,
		HatSize: &result.HatSize,
		Round:   &result.Round,
		Scores:  result.Scores,
		Turn:    &result.Turn,
	})
}

// handleStartTurn begins the active Describer's Turn. The drawn Entry rides the turnStarted
// event to the Describer alone (ADR 0002); every other recipient gets the Turn without it.
func (h *Hub) handleStartNextRound(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	transition, err := reg.StartNextRound(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.events.RoundStarted(transition)
}

func (h *Hub) handleStartTurn(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	playerID, seated := h.requireActingPlayer(gameID, conn)
	if !seated {
		return
	}
	result, err := reg.StartTurn(gameID, playerID, conn.seatEpoch(playerID))
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	scope, ok := reg.ScopeOf(gameID)
	if !ok {
		return
	}
	h.scopedBroadcast(gameID, result.Seq, eventTurnStarted, &scope, func(view registry.RecipientView) any {
		var entry *registry.EntryWire
		if result.Entry.ID != "" {
			entry = &result.Entry
		}
		return registry.TurnEventPayload(result.Turn, result.HatSize, nil, 0, entry, "", result.CanvasGen, view)
	})
}

// handleGotIt scores the in-hand Entry and draws the next. While the Turn continues it fans out
// entryGuessed (the next Entry reaching the Describer only). When the Hat is empty but Penalty hold
// remains, the Turn ends immediately (turnEnded). When the Hat empties entirely the Round is
// complete: a non-final Round fans out roundEnded (the scoreboard intermission); the final Round
// finishes the Game and fans out the stage change with the final scoreboard.
func (h *Hub) handleGotIt(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	playerID, seated := h.requireActingPlayer(gameID, conn)
	if !seated {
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
	result, err := reg.GotIt(gameID, playerID, guesserID, conn.seatEpoch(playerID))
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
	playerID, seated := h.requireActingPlayer(gameID, conn)
	if !seated {
		return
	}
	hatSize := 0
	hasEntry := false
	if peekHat, peekEntry, found := reg.PenaltyContext(gameID); found {
		hatSize = peekHat
		hasEntry = peekEntry
	}
	logging.PenaltyReceived(gameID, playerID, hatSize, hasEntry)
	result, err := reg.Penalty(gameID, playerID, conn.seatEpoch(playerID))
	if err != nil {
		if code, isDomain := domain.ErrorCode(err); isDomain {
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
	playerID, seated := h.requireActingPlayer(gameID, conn)
	if !seated {
		return
	}
	result, err := reg.ConfirmTurnRecap(gameID, playerID, conn.seatEpoch(playerID))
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
	playerID, seated := h.requireActingPlayer(gameID, conn)
	if !seated {
		return
	}
	var body reviseTurnOutcomeCmd
	if !h.decodePayload(gameID, conn, payload, &body) {
		return
	}
	result, err := reg.ReviseTurnOutcome(gameID, playerID, turnRevisionsFromWire(body.Revisions), conn.seatEpoch(playerID))
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	scope, ok := reg.ScopeOf(gameID)
	if !ok {
		return
	}
	// ScopeEventPayload is the single authoritative gate for the Describer-only recap Log (ADR
	// 0002/0010): it clears it for every non-Describer recipient, so this payload carries the log
	// unconditionally and never re-scopes it here.
	full := registry.TurnRecapWire{
		Reason:         result.Reason,
		Turn:           result.Turn,
		Scores:         result.Scores,
		HatSize:        result.HatSize,
		TurnScore:      result.TurnScore,
		WordsReturning: result.WordsReturning,
		RecapDeadline:  result.RecapDeadline,
		Log:            result.Log,
	}
	h.scopedBroadcast(gameID, result.Seq, eventTurnRecapRevised, &scope, func(registry.RecipientView) any { return full })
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
	gen, ok := reg.StrokeStart(gameID, conn.recipientPlayerID(), stroke)
	if !ok {
		return
	}
	h.relayStroke(gameID, conn, eventStrokeStarted, strokeStartedPayload{
		ID: body.ID, Tool: body.Tool, Color: color, Width: width, Point: body.Point, CanvasGen: gen,
	})
}

func (h *Hub) handleStrokePoints(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body strokePointsCmd
	if !h.requireJoinedPayload(gameID, conn, payload, &body) {
		return
	}
	logging.StrokeTraffic(gameID, "inbound", len(body.Points), len(payload))
	playerID := conn.recipientPlayerID()
	relayPts, gen := reg.StrokePoints(gameID, playerID, body.ID, registry.StrokePointsFromWire(body.Points))
	if len(relayPts) == 0 {
		return
	}
	h.relayStroke(gameID, conn, eventStrokePoints, strokePointsPayload{
		ID: body.ID, Points: registry.StrokePointsToWire(relayPts), CanvasGen: gen,
	})
}

func (h *Hub) handleStrokeEnd(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body strokeEndCmd
	if !h.requireJoinedPayload(gameID, conn, payload, &body) {
		return
	}
	gen, ok := reg.StrokeEnd(gameID, conn.recipientPlayerID(), body.ID)
	if !ok {
		return
	}
	// Not a conversion from strokeEndCmd: the inbound command and the outbound relay share a
	// shape today by coincidence, and they are free to diverge (ADR 0013, one home per direction).
	h.relayStroke(gameID, conn, eventStrokeEnded, strokeRefPayload{ID: body.ID, CanvasGen: gen})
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
	gen, ok := reg.StrokeFill(gameID, conn.recipientPlayerID(), stroke)
	if !ok {
		return
	}
	h.relayStroke(gameID, conn, eventStrokeFilled, strokeFilledPayload{
		ID: body.ID, Color: color, Point: body.Point, Tool: "fill", CanvasGen: gen,
	})
}

func (h *Hub) handleStrokeUndo(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	strokeID, gen, ok := reg.StrokeUndo(gameID, conn.recipientPlayerID())
	if !ok {
		return
	}
	h.relayStroke(gameID, conn, eventStrokeUndone, strokeRefPayload{ID: strokeID, CanvasGen: gen})
}

func (h *Hub) handleStrokeClear(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	gen, ok := reg.StrokeClear(gameID, conn.recipientPlayerID())
	if !ok {
		return
	}
	h.relayStroke(gameID, conn, eventStrokeCleared, strokeClearedPayload{CanvasGen: gen})
}
