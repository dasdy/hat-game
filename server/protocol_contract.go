package main

import "sort"

// serverEventTypes returns the server→client event vocabulary parsed from protocol.go.
// Regenerate testdata/protocol_vocab.json after adding an event* constant.
func serverEventTypes() []string {
	events, err := parseProtocolGoServerEvents(protocolGoPath)
	if err != nil {
		panic("serverEventTypes: " + err.Error())
	}
	return events
}

// clientCommandTypes is the canonical client→server command vocabulary derived from
// commandHandlers in ws_handlers.go.
func clientCommandTypes() []string {
	keys := make([]string, 0, len(commandHandlers))
	for key := range commandHandlers {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

// wireErrorCodes lists every stable error code the server may emit on HTTP or /ws (ADR 0004),
// discovered by scanning non-test server sources. Client-only codes (HEALTH_CHECK_FAILED,
// CREATE_FAILED) live in translateApiError.ts but are not issued by the server.
func wireErrorCodes() []string {
	codes, err := scanEmittedWireErrorCodes(".")
	if err != nil {
		panic("wireErrorCodes: " + err.Error())
	}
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
