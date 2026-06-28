package main

import "sort"

// serverEventTypes is the canonical server→client event vocabulary. It must stay aligned with
// the event* constants in protocol.go and ServerEventType in web/src/game/protocol.ts.
func serverEventTypes() []string {
	return []string{
		eventSnapshot,
		eventWelcome,
		eventError,
		eventPlayerJoined,
		eventPlayerRemoved,
		eventPlayerDisconnected,
		eventHostChanged,
		eventGameEnded,
		eventTeamAdded,
		eventTeamRemoved,
		eventTeamRenamed,
		eventPlayerTeamChanged,
		eventSettingsChanged,
		eventStageChanged,
		eventEntrySubmitted,
		eventTurnStarted,
		eventEntryGuessed,
		eventEntryPenalized,
		eventTurnEnded,
		eventTurnRecap,
		eventTurnRecapRevised,
		eventTurnRecapConfirmed,
		eventRoundEnded,
		eventRoundStarted,
		eventSeatsReclaimed,
		eventStrokeStarted,
		eventStrokePoints,
		eventStrokeEnded,
		eventStrokeFilled,
		eventStrokeUndone,
		eventStrokeCleared,
	}
}

// clientCommandTypes is the canonical client→server command vocabulary. It must stay aligned
// with commandHandlers in ws_handlers.go and ClientCommandType in web/src/game/protocol.ts.
func clientCommandTypes() []string {
	keys := make([]string, 0, len(commandHandlers))
	for key := range commandHandlers {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

// wireErrorCodes lists every stable error code the server may emit on HTTP or /ws (ADR 0004).
// Client-only codes (HEALTH_CHECK_FAILED, CREATE_FAILED) live in translateApiError.ts but are
// not issued by the server.
func wireErrorCodes() []string {
	codes := []string{
		"ALREADY_JOINED",
		"BAD_COMMAND",
		"BAD_REQUEST",
		"CANNOT_REMOVE_HOST",
		"COMMAND_FAILED",
		"ENTRY_INVALID",
		"ENTRY_LIMIT",
		"ENTRY_NOT_FOUND",
		"GAME_NOT_FOUND",
		"HAT_EMPTY",
		"INVALID_CREDIT",
		"INVALID_OUTCOME",
		"INVALID_TOKEN",
		"JOIN_FAILED",
		"MISSED_NOT_EDITABLE",
		"NAME_INVALID",
		"NICKNAME_INVALID",
		"NOT_DESCRIBER",
		"NOT_HANDOFF_SAFE",
		"NOT_HOST",
		"NOT_IN_INTERMISSION",
		"NOT_IN_RECAP",
		"NOT_JOINED",
		"NOT_TEAMS_FORMAT",
		"NOT_YOUR_PLAYER",
		"NOT_YOUR_SEAT",
		"PLAYER_NOT_FOUND",
		"ROSTER_LOCKED",
		"ROSTER_NOT_READY",
		"RATE_LIMITED",
		"SETTINGS_BOUNDS",
		"SUPERSEDED",
		"TEAM_BOUNDS",
		"TEAM_NOT_EMPTY",
		"TEAM_NOT_FOUND",
		"TURN_ALREADY_ACTIVE",
		"TURN_NOT_ACTIVE",
		"UNKNOWN_COMMAND",
		"WRONG_STAGE",
	}
	sort.Strings(codes)
	return codes
}

// untranslatedErrorCodes may intentionally fall back to errors:unknown in the client UI.
func untranslatedErrorCodes() map[string]bool {
	return map[string]bool{
		"BAD_COMMAND":     true,
		"BAD_REQUEST":     true,
		"UNKNOWN_COMMAND": true,
	}
}

// clientOnlyErrorCodes are mapped in translateApiError.ts but never emitted by the server.
func clientOnlyErrorCodes() map[string]bool {
	return map[string]bool{
		"CREATE_FAILED":       true,
		"HEALTH_CHECK_FAILED": true,
	}
}
