package registry

import (
	"flag"
	"fmt"
	"os"
	"strings"
	"testing"
)

// updateGolden rewrites generated golden files in place instead of asserting against them.
// Run: go test ./server/registry -run TestLobbyBoundsTSInSync -update.
var updateGolden = flag.Bool("update", false, "rewrite generated golden files (e.g. lobbyBounds.ts)")

// lobbyBound is one named numeric bound the client lobby needs (stepper limits, the team-count
// hint, the roster-readiness floor). The Go consts in config.go are the single source of truth;
// web/src/game/lobbyBounds.ts is generated from this list so the client cannot hard-code — and
// silently diverge from — its own copies. TestLobbyBoundsTSInSync fails if the committed file
// drifts from the Go source.
type lobbyBound struct {
	// name is the exported TS identifier; value is the Go const it mirrors.
	name  string
	value int
}

// lobbyBoundsList enumerates the bounds mirrored to the client, in the order they appear in the
// generated TS module. Add a bound here (and regenerate) rather than hard-coding it client-side.
func lobbyBoundsList() []lobbyBound {
	return []lobbyBound{
		{"MIN_ENTRIES_PER_PLAYER", minEntriesPerPlayer},
		{"MAX_ENTRIES_PER_PLAYER", MaxEntriesPerPlayer},
		{"MIN_TURN_DURATION_SEC", lobbyMinTurnDurationSec},
		{"MAX_TURN_DURATION_SEC", lobbyMaxTurnDurationSec},
		{"TURN_DURATION_STEP_SEC", turnDurationStepSec},
		{"MIN_TEAMS", minTeams},
		{"MAX_TEAMS", maxTeams},
		{"MIN_PLAYERS_PER_TEAM", MinPlayersPerTeam},
		{"MAX_ENTRY_LEN", maxEntryLen},
	}
}

// lobbyBoundsTSPath is the generated client module, relative to the server package directory
// (the test working directory).
const lobbyBoundsTSPath = "../../web/src/game/lobbyBounds.ts"

// renderLobbyBoundsTS renders the generated client constants module from lobbyBoundsList. The
// output is prettier-stable (no semicolons, single trailing newline) so format:check passes.
func renderLobbyBoundsTS() string {
	var builder strings.Builder
	builder.WriteString("// Code generated from server/registry/config.go lobby bounds; DO NOT EDIT.\n")
	builder.WriteString("// Regenerate after changing a bound with:\n")
	builder.WriteString("//   go test ./server/registry -run TestLobbyBoundsTSInSync -update\n")
	builder.WriteString("// The same test fails if this file drifts from the Go source of truth.\n\n")
	for _, bound := range lobbyBoundsList() {
		fmt.Fprintf(&builder, "export const %s = %d\n", bound.name, bound.value)
	}
	return builder.String()
}

// TestLobbyBoundsTSInSync asserts the committed client constants module matches what the Go
// bounds would generate, so changing a bound on the server propagates to the client (or fails
// the build until it is regenerated).
func TestLobbyBoundsTSInSync(t *testing.T) {
	t.Parallel()
	want := renderLobbyBoundsTS()
	if *updateGolden {
		if err := os.WriteFile(lobbyBoundsTSPath, []byte(want), 0o600); err != nil {
			t.Fatalf("write %s: %v", lobbyBoundsTSPath, err)
		}
		return
	}
	got, err := os.ReadFile(lobbyBoundsTSPath)
	if err != nil {
		t.Fatalf("read %s: %v", lobbyBoundsTSPath, err)
	}
	if string(got) != want {
		t.Fatalf("%s is stale; regenerate with:\n  go test ./server/registry -run TestLobbyBoundsTSInSync -update",
			lobbyBoundsTSPath)
	}
}
