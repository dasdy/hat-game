package main

import (
	"encoding/json"
	"errors"
	"strings"
)

// handleCommand validates and dispatches one inbound command. Unparseable frames and unknown
// types are answered with a stable error code rather than dropping the connection.
//
//nolint:cyclop,funlen // wire-command router dispatches one handler per command type
func (h *Hub) handleCommand(registry *Registry, gameID string, conn *wsConn, data []byte) {
	var cmd command
	if err := json.Unmarshal(data, &cmd); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	switch cmd.Type {
	case "join":
		h.handleJoin(registry, gameID, conn, cmd.Payload)
	case "requestSnapshot":
		h.sendSnapshot(registry, gameID, conn)
	case "pickTeam":
		h.handlePickTeam(registry, gameID, conn, cmd.Payload)
	case "assignTeam":
		h.handleAssignTeam(registry, gameID, conn, cmd.Payload)
	case "renameTeam":
		h.handleRenameTeam(registry, gameID, conn, cmd.Payload)
	case "addTeam":
		h.handleAddTeam(registry, gameID, conn, cmd.Payload)
	case "removeTeam":
		h.handleRemoveTeam(registry, gameID, conn, cmd.Payload)
	case "updateSettings":
		h.handleUpdateSettings(registry, gameID, conn, cmd.Payload)
	case "setPlayFormat":
		h.handleSetPlayFormat(registry, gameID, conn, cmd.Payload)
	case "lockRoster":
		h.handleLockRoster(registry, gameID, conn)
	case "submitEntry":
		h.handleSubmitEntry(registry, gameID, conn, cmd.Payload)
	case "startPlay":
		h.handleStartPlay(registry, gameID, conn)
	case "startTurn":
		h.handleStartTurn(registry, gameID, conn)
	case "gotIt":
		h.handleGotIt(registry, gameID, conn, cmd.Payload)
	case "strokeStart":
		h.handleStrokeStart(registry, gameID, conn, cmd.Payload)
	case "strokePoints":
		h.handleStrokePoints(registry, gameID, conn, cmd.Payload)
	case "strokeEnd":
		h.handleStrokeEnd(registry, gameID, conn, cmd.Payload)
	case "addPlayer":
		h.handleAddPlayer(registry, gameID, conn, cmd.Payload)
	case "removePlayer":
		h.handleRemovePlayer(registry, gameID, conn, cmd.Payload)
	case "activatePlayer":
		h.handleActivatePlayer(registry, gameID, conn, cmd.Payload)
	case "reclaimSeats":
		h.handleReclaimSeats(registry, gameID, conn, cmd.Payload)
	default:
		h.sendError(gameID, conn, "UNKNOWN_COMMAND")
	}
}

// sendError delivers a per-recipient error carrying a stable wire code (ADR 0004).
func (h *Hub) sendError(gameID string, conn *wsConn, code string) {
	h.sendDirect(gameID, conn, eventError, map[string]string{"code": code})
}

// handleJoin seats the connection's Player, privately relays its identity + rejoin token, and
// broadcasts the roster addition. A connection may join only once; a domain rejection comes
// back as a stable error code.
func (h *Hub) handleJoin(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if conn.joined() {
		h.sendError(gameID, conn, "ALREADY_JOINED")
		return
	}
	var body joinCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	// The reclaim (which may flip a held seat back to connected) and the seatOwner ownership
	// claim run under one hub-lock hold so a stale connection's releaseSeat can never observe the
	// old owner *after* this connection has reconnected the seat — which would otherwise mark the
	// live seat disconnected. Lock order is hub→registry, matching sendSnapshot.
	h.mu.Lock()
	result, err := registry.Join(gameID, body.Nickname, body.RejoinToken, body.ClientKey)
	if err == nil {
		h.seatLocked(gameID, conn, result.Player.ID)
	}
	h.mu.Unlock()
	if err != nil {
		var cmdErr commandError
		if errors.As(err, &cmdErr) {
			h.sendError(gameID, conn, cmdErr.Code)
			return
		}
		h.sendError(gameID, conn, "JOIN_FAILED")
		return
	}
	// The welcome carries the secret rejoin token, so it goes only to this connection — never
	// through broadcast (ADR 0002: scoping is the protocol's job, not an edge filter).
	h.sendDirect(gameID, conn, eventWelcome, map[string]string{"playerId": result.Player.ID, "rejoinToken": result.Token})
	h.broadcast(gameID, eventPlayerJoined, map[string]any{"player": result.Player, "hostId": result.HostID})
}

func (h *Hub) requireJoined(gameID string, conn *wsConn) bool {
	if !conn.joined() {
		h.sendError(gameID, conn, "NOT_JOINED")
		return false
	}
	return true
}

func (h *Hub) requireHost(registry *Registry, gameID string, conn *wsConn) (*Game, bool) {
	if !h.requireJoined(gameID, conn) {
		return nil, false
	}
	game := registry.Get(gameID)
	if game == nil {
		h.sendError(gameID, conn, "GAME_NOT_FOUND")
		return nil, false
	}
	if !mayExecuteHostCommand(conn, game.HostID) {
		h.sendError(gameID, conn, "NOT_HOST")
		return nil, false
	}
	return game, true
}

func (h *Hub) handleDomainError(gameID string, conn *wsConn, err error) bool {
	if err == nil {
		return true
	}
	var cmdErr commandError
	if errors.As(err, &cmdErr) {
		h.sendError(gameID, conn, cmdErr.Code)
		return false
	}
	h.sendError(gameID, conn, "COMMAND_FAILED")
	return false
}

func (h *Hub) handlePickTeam(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	if !mayExecuteAsPlayer(conn, playerID) {
		h.sendError(gameID, conn, "NOT_YOUR_PLAYER")
		return
	}
	var body teamIDCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	if !h.handleDomainError(gameID, conn, registry.PickTeam(gameID, playerID, body.TeamID)) {
		return
	}
	h.broadcast(gameID, eventPlayerTeamChanged, map[string]string{"playerId": playerID, "teamId": body.TeamID})
}

func (h *Hub) handleAssignTeam(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	game, ok := h.requireHost(registry, gameID, conn)
	if !ok {
		return
	}
	var body assignTeamCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	if game.playerByID(body.PlayerID) == nil {
		h.sendError(gameID, conn, "PLAYER_NOT_FOUND")
		return
	}
	if !h.handleDomainError(gameID, conn, registry.AssignTeam(gameID, body.PlayerID, body.TeamID)) {
		return
	}
	h.broadcast(gameID, eventPlayerTeamChanged, map[string]string{"playerId": body.PlayerID, "teamId": body.TeamID})
}

func (h *Hub) handleRenameTeam(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if _, ok := h.requireHost(registry, gameID, conn); !ok {
		return
	}
	var body renameTeamCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	name, err := registry.RenameTeam(gameID, body.TeamID, body.Name)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcast(gameID, eventTeamRenamed, map[string]string{"teamId": body.TeamID, "name": name})
}

func (h *Hub) handleAddTeam(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if _, ok := h.requireHost(registry, gameID, conn); !ok {
		return
	}
	var body addTeamCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	team, err := registry.AddTeam(gameID, body.Name)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcast(gameID, eventTeamAdded, map[string]any{"team": team})
}

func (h *Hub) handleRemoveTeam(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if _, ok := h.requireHost(registry, gameID, conn); !ok {
		return
	}
	var body removeTeamCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	if !h.handleDomainError(gameID, conn, registry.RemoveTeam(gameID, body.TeamID)) {
		return
	}
	h.broadcast(gameID, eventTeamRemoved, map[string]string{"teamId": body.TeamID})
}

func (h *Hub) handleUpdateSettings(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if _, ok := h.requireHost(registry, gameID, conn); !ok {
		return
	}
	var body updateSettingsCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	if body.EntriesPerPlayer == nil && body.TurnDurationSec == nil && body.Round2Mode == nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	settings, err := registry.UpdateSettings(gameID, body.EntriesPerPlayer, body.TurnDurationSec, body.Round2Mode)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcast(gameID, eventSettingsChanged, settings)
}

func (h *Hub) handleSetPlayFormat(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if _, ok := h.requireHost(registry, gameID, conn); !ok {
		return
	}
	var body setPlayFormatCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	if body.PlayFormat == "" {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	result, err := registry.SetPlayFormat(gameID, body.PlayFormat)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcast(gameID, eventSettingsChanged, result.Settings)
	for _, playerID := range result.ClearedPlayerIDs {
		h.broadcast(gameID, eventPlayerTeamChanged, map[string]string{"playerId": playerID, "teamId": ""})
	}
}

func (h *Hub) handleLockRoster(registry *Registry, gameID string, conn *wsConn) {
	if _, ok := h.requireHost(registry, gameID, conn); !ok {
		return
	}
	stage, entriesPerPlayer, err := registry.LockRoster(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcast(gameID, eventStageChanged, map[string]any{"stage": stage, "entriesPerPlayer": entriesPerPlayer})
}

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
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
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

func (h *Hub) handleStartPlay(registry *Registry, gameID string, conn *wsConn) {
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
func (h *Hub) handleStartTurn(registry *Registry, gameID string, conn *wsConn) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	playerID := conn.recipientPlayerID()
	result, err := registry.StartTurn(gameID, playerID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.scopedBroadcast(gameID, eventTurnStarted, nil, func(view RecipientView) any {
		return turnEventPayload(result.Turn, result.HatSize, nil, &result.Entry, playerID, view)
	})
}

// handleGotIt scores the in-hand Entry and draws the next. While the Turn continues it fans out
// entryGuessed (the next Entry reaching the Describer only). When the Hat empties the Round is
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
	switch result.Boundary {
	case boundaryFinished:
		h.broadcast(gameID, eventStageChanged, map[string]any{
			"stage":      StageFinished.String(),
			"scores":     result.Scores,
			"scoreboard": result.Scoreboard,
		})
	case boundaryRoundEnded:
		h.broadcast(gameID, eventRoundEnded, map[string]any{
			"round":                result.Round,
			"scores":               result.Scores,
			"roundScores":          result.RoundScores,
			"intermissionDeadline": result.IntermissionDeadline,
		})
	default:
		h.scopedBroadcast(gameID, eventEntryGuessed, nil, func(view RecipientView) any {
			return turnEventPayload(result.Turn, result.HatSize, result.Scores, result.NextEntry, playerID, view)
		})
	}
}

// turnEventPayload builds a per-recipient Turn event body. The Entry is nested inside the Turn
// (mirroring the snapshot) only when this recipient is the Describer (describerID), upholding the
// Entry-secrecy invariant (ADR 0002); everyone else gets the Turn without it. The turn argument
// is taken by value, so attaching the Entry mutates only this recipient's copy. A nil scores map
// is omitted (turnStarted carries no score change).
func turnEventPayload(
	turn turnWire, hatSize int, scores map[string]int, entry *entryWire, describerID string, view RecipientView,
) any {
	if entry != nil && view.RecipientPlayerID != "" && view.RecipientPlayerID == describerID {
		turn.Entry = entry
	}
	payload := map[string]any{"turn": turn, "hatSize": hatSize}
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
	if !h.requireJoined(gameID, conn) {
		return
	}
	var body strokeStartCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	stroke := strokeWire{ID: body.ID, Color: body.Color, Width: body.Width, Points: []strokePoint{body.Point}}
	if !registry.StrokeStart(gameID, conn.recipientPlayerID(), stroke) {
		return
	}
	// Relay the command shape (singular point), not the internal strokeWire buffer shape (points
	// array). Watchers' clients fold strokeStarted via payload.point (issue 11).
	h.relayStroke(gameID, conn, eventStrokeStarted, map[string]any{
		"id":    body.ID,
		"color": body.Color,
		"width": body.Width,
		"point": body.Point,
	})
}

func (h *Hub) handleStrokePoints(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	var body strokePointsCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	if !registry.StrokePoints(gameID, conn.recipientPlayerID(), body.ID, body.Points) {
		return
	}
	h.relayStroke(gameID, conn, eventStrokePoints, map[string]any{"id": body.ID, "points": body.Points})
}

func (h *Hub) handleStrokeEnd(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	var body strokeEndCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	if !registry.StrokeEnd(gameID, conn.recipientPlayerID(), body.ID) {
		return
	}
	h.relayStroke(gameID, conn, eventStrokeEnded, map[string]any{"id": body.ID})
}

func (h *Hub) handleAddPlayer(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	var body addPlayerCmd
	if err := json.Unmarshal(payload, &body); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	h.mu.Lock()
	result, err := registry.AddPlayer(gameID, body.Nickname)
	if err == nil {
		h.claimSeatLocked(gameID, conn, result.Player.ID)
	}
	h.mu.Unlock()
	if err != nil {
		var cmdErr commandError
		if errors.As(err, &cmdErr) {
			h.sendError(gameID, conn, cmdErr.Code)
			return
		}
		h.sendError(gameID, conn, "COMMAND_FAILED")
		return
	}
	h.sendDirect(gameID, conn, eventWelcome, map[string]string{
		"playerId": result.Player.ID, "rejoinToken": result.Token,
	})
	h.broadcast(gameID, eventPlayerJoined, map[string]any{"player": result.Player, "hostId": result.HostID})
}

func (h *Hub) handleRemovePlayer(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	var body removePlayerCmd
	if err := json.Unmarshal(payload, &body); err != nil || body.PlayerID == "" {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	h.mu.Lock()
	if !conn.hasSeatedPlayer(body.PlayerID) {
		h.mu.Unlock()
		h.sendError(gameID, conn, "NOT_YOUR_SEAT")
		return
	}
	err := registry.RemovePlayer(gameID, body.PlayerID)
	if err == nil {
		delete(h.seatOwner, body.PlayerID)
		conn.removeSeatedPlayer(body.PlayerID)
	}
	h.mu.Unlock()
	if err != nil {
		var cmdErr commandError
		if errors.As(err, &cmdErr) {
			h.sendError(gameID, conn, cmdErr.Code)
			return
		}
		h.sendError(gameID, conn, "COMMAND_FAILED")
		return
	}
	h.broadcast(gameID, eventPlayerRemoved, map[string]string{"playerId": body.PlayerID})
}

func (h *Hub) handleActivatePlayer(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	var body activatePlayerCmd
	if err := json.Unmarshal(payload, &body); err != nil || body.PlayerID == "" {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	// Hold the hub lock across the seat check and the switch so a concurrent reclaim cannot evict
	// the seat between them (which would strand the Active Player on a seat this client lost).
	h.mu.Lock()
	if !conn.hasSeatedPlayer(body.PlayerID) {
		h.mu.Unlock()
		h.sendError(gameID, conn, "NOT_YOUR_SEAT")
		return
	}
	game := registry.Get(gameID)
	if game == nil {
		h.mu.Unlock()
		h.sendError(gameID, conn, "GAME_NOT_FOUND")
		return
	}
	if !handoffSafe(game) {
		h.mu.Unlock()
		h.sendError(gameID, conn, "NOT_HANDOFF_SAFE")
		return
	}
	conn.setActivePlayer(body.PlayerID)
	h.mu.Unlock()
	h.sendSnapshot(registry, gameID, conn)
}

type boundSeat struct {
	PlayerID    string `json:"playerId"`
	RejoinToken string `json:"rejoinToken"`
}

type failedSeat struct {
	Token string `json:"token"`
	Code  string `json:"code"`
}

type reclaimBatch struct {
	bound       []boundSeat
	failed      []failedSeat
	reconnected []joinResult
}

func reclaimErrorCode(err error) string {
	var cmdErr commandError
	if errors.As(err, &cmdErr) {
		return cmdErr.Code
	}
	return "INVALID_TOKEN"
}

// reclaimBatchLocked re-binds each token to conn under the hub lock (issue 10).
func (h *Hub) reclaimBatchLocked(registry *Registry, gameID string, conn *wsConn, tokens []string) reclaimBatch {
	batch := reclaimBatch{
		bound:       make([]boundSeat, 0, len(tokens)),
		failed:      make([]failedSeat, 0),
		reconnected: make([]joinResult, 0, len(tokens)),
	}
	for _, token := range tokens {
		result, err := registry.ReclaimByToken(gameID, token)
		if err != nil {
			batch.failed = append(batch.failed, failedSeat{Token: token, Code: reclaimErrorCode(err)})
			continue
		}
		h.claimSeatLocked(gameID, conn, result.Player.ID)
		batch.bound = append(batch.bound, boundSeat{PlayerID: result.Player.ID, RejoinToken: result.Token})
		batch.reconnected = append(batch.reconnected, result)
	}
	return batch
}

func (h *Hub) handleReclaimSeats(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if conn.joined() {
		h.sendError(gameID, conn, "ALREADY_JOINED")
		return
	}
	var body reclaimSeatsCmd
	if err := json.Unmarshal(payload, &body); err != nil || len(body.RejoinTokens) == 0 {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	h.mu.Lock()
	batch := h.reclaimBatchLocked(registry, gameID, conn, body.RejoinTokens)
	if body.ActivePlayerID != "" && conn.hasSeatedPlayer(body.ActivePlayerID) {
		conn.setActivePlayer(body.ActivePlayerID)
	}
	h.mu.Unlock()
	activePlayerID := conn.recipientPlayerID()
	h.sendDirect(gameID, conn, eventSeatsReclaimed, map[string]any{
		"bound": batch.bound, "failed": batch.failed, "activePlayerId": activePlayerID,
	})
	for _, result := range batch.reconnected {
		h.broadcast(gameID, eventPlayerJoined, map[string]any{"player": result.Player, "hostId": result.HostID})
	}
	if len(batch.bound) > 0 {
		h.sendSnapshot(registry, gameID, conn)
	}
}
