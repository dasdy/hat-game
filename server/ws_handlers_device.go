package main

import (
	"encoding/json"
	"errors"
)

func (h *Hub) handleAddPlayer(registry *Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body addPlayerCmd
	if !h.requireJoinedPayload(gameID, conn, payload, &body) {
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
