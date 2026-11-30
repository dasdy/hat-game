package hub

import (
	"encoding/json"
	"sort"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/internal/logging"
	"github.com/dasdy/hat-game/server/registry"
)

// commandHandler dispatches one inbound wire command after the envelope is parsed.
type commandHandler func(h *Hub, reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage)

var commandHandlers = map[string]commandHandler{
	"join":               (*Hub).handleJoin,
	"requestSnapshot":    (*Hub).handleRequestSnapshot,
	"pickTeam":           (*Hub).handlePickTeam,
	"assignTeam":         (*Hub).handleAssignTeam,
	"renameTeam":         (*Hub).handleRenameTeam,
	"addTeam":            (*Hub).handleAddTeam,
	"removeTeam":         (*Hub).handleRemoveTeam,
	"updateSettings":     (*Hub).handleUpdateSettings,
	"setPlayFormat":      (*Hub).handleSetPlayFormat,
	"resetAssignments":   (*Hub).handleResetAssignments,
	"shuffleAssignments": (*Hub).handleShuffleAssignments,
	"lockRoster":         (*Hub).handleLockRoster,
	"rematch":            (*Hub).handleRematch,
	"submitEntry":        (*Hub).handleSubmitEntry,
	"editEntry":          (*Hub).handleEditEntry,
	"removeEntry":        (*Hub).handleRemoveEntry,
	"startPlay":          (*Hub).handleStartPlay,
	"startNextRound":     (*Hub).handleStartNextRound,
	"startTurn":          (*Hub).handleStartTurn,
	"gotIt":              (*Hub).handleGotIt,
	"penalty":            (*Hub).handlePenalty,
	"confirmTurnRecap":   (*Hub).handleConfirmTurnRecap,
	"reviseTurnOutcome":  (*Hub).handleReviseTurnOutcome,
	"strokeStart":        (*Hub).handleStrokeStart,
	"strokePoints":       (*Hub).handleStrokePoints,
	"strokeEnd":          (*Hub).handleStrokeEnd,
	"strokeFill":         (*Hub).handleStrokeFill,
	"strokeUndo":         (*Hub).handleStrokeUndo,
	"strokeClear":        (*Hub).handleStrokeClear,
	"addPlayer":          (*Hub).handleAddPlayer,
	"removePlayer":       (*Hub).handleRemovePlayer,
	"renamePlayer":       (*Hub).handleRenamePlayer,
	"activatePlayer":     (*Hub).handleActivatePlayer,
	"reclaimSeats":       (*Hub).handleReclaimSeats,
}

// strokeCommands is the drawing command family exempt from the per-connection command rate limit
// (issue 81): stroke messages are high-cadence during a drawing Round and already carry their own
// per-Game point bucket (server/registry/strokes.go). It is colocated with commandHandlers so the exemption
// set stays in sync with the stroke handlers registered above.
var strokeCommands = map[string]struct{}{
	"strokeStart":  {},
	"strokePoints": {},
	"strokeEnd":    {},
	"strokeFill":   {},
	"strokeUndo":   {},
	"strokeClear":  {},
}

// CommandTypes reports every client→server command type this hub dispatches, for the protocol
// contract test in main (ADR 0004). It reads the live dispatch table rather than a hand-kept
// list, so registering a handler is the only step needed to add a command to the contract. Dev
// commands are excluded: they are gated off in production and are not part of the wire contract
// (ADR 0017).
func CommandTypes() []string {
	types := make([]string, 0, len(commandHandlers))
	for commandType := range commandHandlers {
		types = append(types, commandType)
	}
	sort.Strings(types)
	return types
}

// isStrokeCommand reports whether a wire command type is part of the exempt drawing family.
func isStrokeCommand(commandType string) bool {
	_, ok := strokeCommands[commandType]
	return ok
}

// handleCommand validates and dispatches one inbound command. Unparseable frames and unknown
// types are answered with a stable error code rather than dropping the connection.
func (h *Hub) handleCommand(reg *registry.Registry, gameID string, conn *wsConn, data []byte) {
	var cmd command
	if err := json.Unmarshal(data, &cmd); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return
	}
	handler, ok := commandHandlers[cmd.Type]
	if !ok {
		// Developer-mode commands are honored only when the server was started with dev mode
		// enabled (HAT_DEV_MODE, issue 78/ADR 0017). When disabled they are indistinguishable from
		// any unknown type, so a normal deployment never advertises or honors them — no new
		// production attack surface even if a client sends one.
		if devHandler, isDev := devCommandHandlers[cmd.Type]; isDev && h.devEnabled {
			devHandler(h, reg, gameID, conn, cmd.Payload)
			return
		}
		h.sendError(gameID, conn, "UNKNOWN_COMMAND", cmd.Type)
		return
	}
	handler(h, reg, gameID, conn, cmd.Payload)
}

func (h *Hub) handleRequestSnapshot(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	h.sendSnapshot(reg, gameID, conn)
}

// sendError delivers a per-recipient error carrying a stable wire code (ADR 0004).
func (h *Hub) sendError(gameID string, conn *wsConn, code string, command ...string) {
	cmd := ""
	if len(command) > 0 {
		cmd = command[0]
	}
	playerID := ""
	if conn != nil {
		playerID = conn.recipientPlayerID()
	}
	logging.CommandRejected(gameID, playerID, cmd, code)
	h.sendDirect(gameID, conn, eventError, errorPayload{Code: code})
}

func (h *Hub) requireJoined(gameID string, conn *wsConn) bool {
	if !conn.joined() {
		h.sendError(gameID, conn, "NOT_JOINED")
		return false
	}
	return true
}

func (h *Hub) requireHost(reg *registry.Registry, gameID string, conn *wsConn) (string, bool) {
	if !h.requireJoined(gameID, conn) {
		return "", false
	}
	hostID, found := reg.HostID(gameID)
	if !found {
		h.sendError(gameID, conn, "GAME_NOT_FOUND")
		return "", false
	}
	if !mayExecuteHostCommand(conn, hostID) {
		h.sendError(gameID, conn, "NOT_HOST")
		return "", false
	}
	return hostID, true
}

func (h *Hub) handleDomainError(gameID string, conn *wsConn, err error) bool {
	if err == nil {
		return true
	}
	if code, ok := domain.ErrorCode(err); ok {
		h.sendError(gameID, conn, code)
		return false
	}
	logging.Current().Error("unexpected command failure", "game_id", gameID, "err", err)
	h.sendError(gameID, conn, "COMMAND_FAILED")
	return false
}

// decodePayload unmarshals payload into dst; BAD_COMMAND on failure.
func (h *Hub) decodePayload(gameID string, conn *wsConn, payload json.RawMessage, dst any) bool {
	if err := json.Unmarshal(payload, dst); err != nil {
		h.sendError(gameID, conn, "BAD_COMMAND")
		return false
	}
	return true
}

// requireJoinedPayload gates on NOT_JOINED, then unmarshals payload into dst; BAD_COMMAND on failure.
func (h *Hub) requireJoinedPayload(gameID string, conn *wsConn, payload json.RawMessage, dst any) bool {
	if !h.requireJoined(gameID, conn) {
		return false
	}
	return h.decodePayload(gameID, conn, payload, dst)
}

// requireHostPayload gates on requireHost, then unmarshals payload into dst; BAD_COMMAND on failure.
func (h *Hub) requireHostPayload(
	reg *registry.Registry, gameID string, conn *wsConn, payload json.RawMessage, dst any,
) (string, bool) {
	hostID, ok := h.requireHost(reg, gameID, conn)
	if !ok {
		return "", false
	}
	if !h.decodePayload(gameID, conn, payload, dst) {
		return "", false
	}
	return hostID, true
}

// requireActingPlayer returns the Active Player only when that seat is still bound to conn.
// Re-checking after requireJoined closes the supersession window where an old tab captured a
// playerID and then lost the seat before the registry mutation ran.
func (h *Hub) requireActingPlayer(gameID string, conn *wsConn) (string, bool) {
	if !h.requireJoined(gameID, conn) {
		return "", false
	}
	playerID := conn.recipientPlayerID()
	if playerID == "" || !conn.hasSeatedPlayer(playerID) {
		h.sendError(gameID, conn, "NOT_JOINED")
		return "", false
	}
	return playerID, true
}
