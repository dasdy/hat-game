package main

import "encoding/json"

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

func (h *Hub) handleDevSkipTimer(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireHost(registry, gameID, conn) {
		return
	}
	transition, err := registry.DevSkipTurn(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.TurnRecap(transition)
}

func (h *Hub) handleDevJumpToRound(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireHost(registry, gameID, conn) {
		return
	}
	transition, err := registry.DevJumpToRound(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.RoundStarted(transition)
}

func (h *Hub) handleDevJumpToFinished(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireHost(registry, gameID, conn) {
		return
	}
	result, err := registry.DevJumpToFinished(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcastDevFinished(gameID, result)
}

func (h *Hub) handleDevDemoFinished(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireHost(registry, gameID, conn) {
		return
	}
	result, err := registry.DevDemoFinished(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	h.broadcastDevFinished(gameID, result)
}

// broadcastDevFinished fans out the Finished stageChanged for the dev jump/demo, carrying the
// scoreboard and (when present) the fun-stats payload (issues 79, 80).
func (h *Hub) broadcastDevFinished(gameID string, result devFinishResult) {
	payload := map[string]any{
		"stage":      StageFinished.String(),
		"scores":     result.Scores,
		"scoreboard": result.Scoreboard,
	}
	if result.Stats != nil {
		payload["stats"] = result.Stats
	}
	h.broadcast(gameID, eventStageChanged, payload)
}

func (h *Hub) handleDevFillEntries(registry *Registry, gameID string, conn *wsConn, _ json.RawMessage) {
	if !h.requireHost(registry, gameID, conn) {
		return
	}
	filled, err := registry.DevFillEntries(gameID)
	if !h.handleDomainError(gameID, conn, err) {
		return
	}
	scope, ok := registry.ScopeOf(gameID)
	if !ok {
		return // Game reaped between the fill and the broadcast; nothing to fan out.
	}
	// Fan each generated Entry out as a normal entrySubmitted event. scopeEventPayload strips the
	// author-private `entry` for non-authors exactly as the real submit path does; the words are
	// fake anyway, so there is no secrecy concern (ADR 0002/0012).
	for _, entry := range filled {
		full := map[string]any{
			"playerId": entry.PlayerID,
			"count":    entry.Count,
			"done":     entry.Done,
			"entry":    entryWire{ID: entry.EntryID, Text: entry.Text},
		}
		h.scopedBroadcast(gameID, eventEntrySubmitted, &scope, func(RecipientView) any { return full })
	}
}
