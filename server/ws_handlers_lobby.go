package main

import (
	"encoding/json"
	"errors"

	"github.com/dasdy/hat-game/server/internal/logging"
)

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
		if cmdErr, ok := errors.AsType[commandError](err); ok {
			h.sendError(gameID, conn, cmdErr.Code, "join")
			return
		}
		h.sendError(gameID, conn, "JOIN_FAILED", "join")
		return
	}
	logging.WithGame(gameID).Info("player joined",
		"player_id", result.Player.ID,
		"rejoin", result.Reconnected,
	)
	// The welcome carries the secret rejoin token, so it goes only to this connection — never
	// through broadcast (ADR 0002: scoping is the protocol's job, not an edge filter).
	h.sendDirect(gameID, conn, eventWelcome, map[string]string{"playerId": result.Player.ID, "rejoinToken": result.Token})
	h.broadcast(gameID, eventPlayerJoined, map[string]any{"player": result.Player, "hostId": result.HostID})
	// On a reconnect the WS-open snapshot was taken before this seat was bound (empty recipient),
	// so it lacked this Player's author-private state (e.g. Submission MyEntries — scoping.go). Now
	// that the seat is re-bound, re-issue a scoped snapshot so the client resyncs deterministically
	// rather than depending on a later sequence gap (issue 81). Order matches handleReclaimSeats:
	// after the playerJoined broadcast so the snapshot carries the current high-water seq. A fresh
	// first-time join is only possible in the lobby, where there is no author-private state to
	// restore, so it needs no extra frame.
	if result.Reconnected {
		h.sendSnapshot(registry, gameID, conn)
	}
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
	if !h.decodePayload(gameID, conn, payload, &body) {
		return
	}
	if !h.handleDomainError(gameID, conn, registry.PickTeam(gameID, playerID, body.TeamID)) {
		return
	}
	h.broadcast(gameID, eventPlayerTeamChanged, map[string]string{"playerId": playerID, "teamId": body.TeamID})
}

func (h *Hub) handleAssignTeam(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body assignTeamCmd
	if !h.requireJoinedPayload(gameID, conn, payload, &body) {
		return
	}
	hostID, hasPlayer, ok := registry.HostAndPlayer(gameID, body.PlayerID)
	if !ok {
		h.sendError(gameID, conn, "GAME_NOT_FOUND")
		return
	}
	if !hasPlayer {
		h.sendError(gameID, conn, "PLAYER_NOT_FOUND")
		return
	}
	hostOK := mayExecuteHostCommand(conn, hostID)
	seatOK := conn.hasSeatedPlayer(body.PlayerID)
	if !hostOK && !seatOK {
		h.sendError(gameID, conn, "NOT_YOUR_PLAYER")
		return
	}
	if !h.handleDomainError(gameID, conn, registry.AssignTeam(gameID, body.PlayerID, body.TeamID)) {
		return
	}
	h.broadcast(gameID, eventPlayerTeamChanged, map[string]string{"playerId": body.PlayerID, "teamId": body.TeamID})
}

func (h *Hub) handleRenameTeam(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body renameTeamCmd
	if !h.requireHostPayload(registry, gameID, conn, payload, &body) {
		return
	}
	name, err := registry.RenameTeam(gameID, body.TeamID, body.Name)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcast(gameID, eventTeamRenamed, map[string]string{"teamId": body.TeamID, "name": name})
}

func (h *Hub) handleAddTeam(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body addTeamCmd
	if !h.requireHostPayload(registry, gameID, conn, payload, &body) {
		return
	}
	team, err := registry.AddTeam(gameID, body.Name)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcast(gameID, eventTeamAdded, map[string]any{"team": team})
}

func (h *Hub) handleRemoveTeam(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body removeTeamCmd
	if !h.requireHostPayload(registry, gameID, conn, payload, &body) {
		return
	}
	if !h.handleDomainError(gameID, conn, registry.RemoveTeam(gameID, body.TeamID)) {
		return
	}
	h.broadcast(gameID, eventTeamRemoved, map[string]string{"teamId": body.TeamID})
}

func (h *Hub) handleUpdateSettings(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body updateSettingsCmd
	if !h.requireHostPayload(registry, gameID, conn, payload, &body) {
		return
	}
	if body.EntriesPerPlayer == nil && body.TurnDurationSec == nil && body.Round2Mode == nil && body.PenaltyMode == nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	settings, err := registry.UpdateSettings(
		gameID,
		body.EntriesPerPlayer,
		body.TurnDurationSec,
		body.Round2Mode,
		body.PenaltyMode,
	)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcast(gameID, eventSettingsChanged, settings)
}

func (h *Hub) handleSetPlayFormat(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body setPlayFormatCmd
	if !h.requireHostPayload(registry, gameID, conn, payload, &body) {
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
	h.broadcastTeamAssignments(gameID, result.Cleared)
}

// handleResetAssignments returns every Player to the Bench (issue 96). Host-only and, via the
// domain guards, Configuration- and Teams-only. Like handleSetPlayFormat's Free-for-all clear it
// fans out one playerTeamChanged per Player who actually moved, so no new event type is needed
// and an already-empty roster broadcasts nothing.
func (h *Hub) handleResetAssignments(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireHost(registry, gameID, conn) {
		return
	}
	changed, err := registry.ResetAssignments(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcastTeamAssignments(gameID, changed)
}

// handleShuffleAssignments re-rolls all Players onto Teams (issue 96), same gates and same
// per-Player fan-out as handleResetAssignments.
func (h *Hub) handleShuffleAssignments(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireHost(registry, gameID, conn) {
		return
	}
	changed, err := registry.ShuffleAssignments(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcastTeamAssignments(gameID, changed)
}

// broadcastTeamAssignments fans out one playerTeamChanged per moved Player, reusing the existing
// event rather than adding a bulk one, so foldGameEvent and the snapshot are untouched.
func (h *Hub) broadcastTeamAssignments(gameID string, changed []teamAssignment) {
	for _, moved := range changed {
		h.broadcast(gameID, eventPlayerTeamChanged, map[string]string{"playerId": moved.PlayerID, "teamId": moved.TeamID})
	}
}

func (h *Hub) handleLockRoster(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireHost(registry, gameID, conn) {
		return
	}
	stage, entriesPerPlayer, err := registry.LockRoster(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcast(gameID, eventStageChanged, map[string]any{"stage": stage, "entriesPerPlayer": entriesPerPlayer})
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
	if cmdErr, ok := errors.AsType[commandError](err); ok {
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
