package hub

import (
	"encoding/json"

	"github.com/dasdy/hat-game/server/registry"
)

// devCommandHandlers dispatches developer-mode commands (issue 78, ADR 0017). It is consulted by
// handleCommand only when the Hub was started with dev mode enabled (HAT_DEV_MODE); otherwise these
// types fall through to the normal UNKNOWN_COMMAND path, so a production server neither advertises
// nor honors them. Dev commands are Host-scoped — a debugging affordance for whoever runs the game.
var devCommandHandlers = map[string]commandHandler{
	"devSkipTimer":      (*Hub).handleDevSkipTimer,
	"devJumpToRound":    (*Hub).handleDevJumpToRound,
	"devJumpToFinished": (*Hub).handleDevJumpToFinished,
	"devDemoFinished":   (*Hub).handleDevDemoFinished,
	"devFillEntries":    (*Hub).handleDevFillEntries,
}

func (h *Hub) handleDevSkipTimer(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	hostID, ok := h.requireHost(reg, gameID, conn)
	if !ok {
		return
	}
	transition, err := reg.DevSkipTurn(gameID, hostID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.events.TurnRecap(transition)
}

func (h *Hub) handleDevJumpToRound(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	hostID, ok := h.requireHost(reg, gameID, conn)
	if !ok {
		return
	}
	transition, err := reg.DevJumpToRound(gameID, hostID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.events.RoundStarted(transition)
}

func (h *Hub) handleDevJumpToFinished(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	hostID, ok := h.requireHost(reg, gameID, conn)
	if !ok {
		return
	}
	result, err := reg.DevJumpToFinished(gameID, hostID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.events.DevFinished(gameID, result)
}

func (h *Hub) handleDevDemoFinished(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	hostID, ok := h.requireHost(reg, gameID, conn)
	if !ok {
		return
	}
	result, err := reg.DevDemoFinished(gameID, hostID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.events.DevFinished(gameID, result)
}

func (h *Hub) handleDevFillEntries(reg *registry.Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	hostID, isHost := h.requireHost(reg, gameID, conn)
	if !isHost {
		return
	}
	filled, err := reg.DevFillEntries(gameID, hostID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	scope, gameExists := reg.ScopeOf(gameID)
	if !gameExists {
		return // Game reaped between the fill and the broadcast; nothing to fan out.
	}
	// Fan each generated Entry out as a normal entrySubmitted event. scopeEventPayload strips the
	// author-private `entry` for non-authors exactly as the real submit path does; the words are
	// fake anyway, so there is no secrecy concern (ADR 0002/0012).
	for _, entry := range filled {
		full := registry.EntryProgressWire{
			PlayerID: entry.PlayerID,
			Count:    entry.Count,
			Done:     entry.Done,
			Entry:    &registry.EntryWire{ID: entry.EntryID, Text: entry.Text},
		}
		h.scopedBroadcast(gameID, entry.Seq, eventEntrySubmitted, &scope, func(registry.RecipientView) any { return full })
	}
}
