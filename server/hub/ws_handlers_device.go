package hub

import (
	"encoding/json"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
)

func (h *Hub) handleAddPlayer(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	var body addPlayerCmd
	if !h.requireJoinedPayload(gameID, conn, payload, &body) {
		return
	}
	h.mu.Lock()
	result, err := reg.AddPlayer(gameID, body.Nickname)
	if err == nil {
		h.claimSeatLocked(gameID, conn, result.Player.ID, result.SeatEpoch)
	}
	h.mu.Unlock()
	if err != nil {
		if code, ok := domain.ErrorCode(err); ok {
			h.sendError(gameID, conn, code)
			return
		}
		h.sendError(gameID, conn, "COMMAND_FAILED")
		return
	}
	h.sendDirect(gameID, conn, eventWelcome, welcomePayload{
		PlayerID: result.Player.ID, RejoinToken: result.Token,
	})
	h.broadcast(gameID, result.Seq, eventPlayerJoined, registry.PlayerJoinedWire{
		Player: result.Player, HostID: result.HostID,
	})
}

// removePlayerSeatsLocked unbinds a removed Player from seatOwner. Host kicks evict the victim
// connection; seat-owner removal clears only the requesting connection (issue 84).
func (h *Hub) removePlayerSeatsLocked(gameID string, conn *wsConn, playerID string, hostKick bool) {
	if hostKick {
		h.evictKickedSeatLocked(gameID, playerID)
		return
	}
	delete(h.seatOwner, playerID)
	conn.removeSeatedPlayer(playerID)
}

func removePlayerAuthority(
	reg *registry.Registry, gameID string, conn *wsConn, playerID string,
) (bool, string, bool) {
	hostID, hasPlayer, gameOK := reg.HostAndPlayer(gameID, playerID)
	if !gameOK {
		return false, "GAME_NOT_FOUND", false
	}
	if !hasPlayer {
		return false, "PLAYER_NOT_FOUND", false
	}
	hostOK := mayExecuteHostCommand(conn, hostID)
	seatOK := conn.hasSeatedPlayer(playerID)
	if !hostOK && !seatOK {
		return false, "NOT_YOUR_SEAT", false
	}
	return hostOK && !seatOK, "", true
}

func (h *Hub) handleRemovePlayer(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	var body removePlayerCmd
	if err := json.Unmarshal(payload, &body); err != nil || body.PlayerID == "" {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	h.mu.Lock()
	hostKick, errCode, ok := removePlayerAuthority(reg, gameID, conn, body.PlayerID)
	if !ok {
		h.mu.Unlock()
		h.sendError(gameID, conn, errCode)
		return
	}
	seq, err := reg.RemovePlayer(gameID, body.PlayerID)
	if err == nil {
		h.removePlayerSeatsLocked(gameID, conn, body.PlayerID, hostKick)
	}
	h.mu.Unlock()
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcast(gameID, seq, eventPlayerRemoved, registry.PlayerRefWire{PlayerID: body.PlayerID})
}

func (h *Hub) handleRenamePlayer(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
	if !h.requireJoined(gameID, conn) {
		return
	}
	var body renamePlayerCmd
	if err := json.Unmarshal(payload, &body); err != nil || body.PlayerID == "" {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	// Seat-scoped authority (ADR 0007): a client may rename only a Player it seats — its own
	// name or an own-device guest. There is no Host override for renames.
	h.mu.Lock()
	seatOK := conn.hasSeatedPlayer(body.PlayerID)
	h.mu.Unlock()
	if !seatOK {
		h.sendError(gameID, conn, "NOT_YOUR_SEAT")
		return
	}
	name, seq, err := reg.RenamePlayer(gameID, body.PlayerID, body.Name)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcast(gameID, seq, eventPlayerRenamed, registry.PlayerRenamedWire{PlayerID: body.PlayerID, Nickname: name})
}

func (h *Hub) handleActivatePlayer(reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage) {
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
	safe, ok := reg.HandoffSafe(gameID)
	if !ok {
		h.mu.Unlock()
		h.sendError(gameID, conn, "GAME_NOT_FOUND")
		return
	}
	if !safe {
		h.mu.Unlock()
		h.sendError(gameID, conn, "NOT_HANDOFF_SAFE")
		return
	}
	conn.setActivePlayer(body.PlayerID)
	h.mu.Unlock()
	h.sendSnapshot(reg, gameID, conn)
}
