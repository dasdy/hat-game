package main

import "github.com/dasdy/hat-game/server/hub"

// serverEventTypes returns the server→client event vocabulary parsed from protocol.go.
// Regenerate testdata/protocol_vocab.json after adding an event* constant.
func serverEventTypes() []string {
	path, err := locateProtocolSource(serverSourceRoot)
	if err != nil {
		panic("serverEventTypes: " + err.Error())
	}
	events, err := parseProtocolGoServerEvents(path)
	if err != nil {
		panic("serverEventTypes: " + err.Error())
	}
	return events
}

// clientCommandTypes is the canonical client→server command vocabulary, read off the hub's live
// dispatch table (hub.CommandTypes). Unlike the event and error-code scans below it is a compile
// -time dependency rather than a text scan, so moving the handlers to another package breaks the
// build here instead of quietly shrinking testdata/protocol_vocab.json.
func clientCommandTypes() []string {
	return hub.CommandTypes()
}

// wireErrorCodes lists every stable error code the server may emit on HTTP or /ws (ADR 0004),
// discovered by scanning non-test server sources. Client-only codes (HEALTH_CHECK_FAILED,
// CREATE_FAILED) live in translateApiError.ts but are not issued by the server.
func wireErrorCodes() []string {
	codes, err := scanEmittedWireErrorCodes(serverSourceRoot)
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
		// Developer-mode only (issue 78, ADR 0017): the dev panel disables the control that would
		// emit this, and dev mode is never reachable by real players, so it needs no player-facing
		// translation.
		"DEV_AT_FINAL_ROUND": true,
	}
}

// clientOnlyErrorCodes are mapped in translateApiError.ts but never emitted by the server.
func clientOnlyErrorCodes() map[string]bool {
	return map[string]bool{
		"CREATE_FAILED":       true,
		"HEALTH_CHECK_FAILED": true,
	}
}
