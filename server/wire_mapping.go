package main

// Inbound wire mapping. Command DTOs live with the handlers that unmarshal them, so the
// registry never takes a *Cmd type as a parameter (ADR 0013); this is where they become
// domain values.

import "github.com/dasdy/hat-game/server/registry"

// turnRevisionsFromWire maps inbound recap edits to their domain form, so the recap rules never
// take a JSON command struct as a parameter (issue 89).
func turnRevisionsFromWire(revisions []turnLogRevisionCmd) []registry.TurnRevision {
	if revisions == nil {
		return nil
	}
	out := make([]registry.TurnRevision, len(revisions))
	for i, rev := range revisions {
		out[i] = registry.TurnRevision(rev)
	}
	return out
}
