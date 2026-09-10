package hub

// Dev-mode gating over the wire (ADR 0017). The registry-level dev command tests live with
// the registry; these two need a real server to prove the gate.

import (
	"net/http/httptest"
	"testing"

	"github.com/dasdy/hat-game/server/internal/testutil"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
)

// TestDevCommandRejectedWhenDevModeDisabled is the production-boundary check (Gating req #2): a
// server started without HAT_DEV_MODE must answer dev commands as UNKNOWN_COMMAND, honoring nothing.
func TestDevCommandRejectedWhenDevModeDisabled(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	hub := New() // devEnabled defaults to false
	srv := httptest.NewServer(testHandler(reg, hub))
	defer srv.Close()

	game := testutil.MustCreate(t, reg)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	sendCommand(t, host, "devJumpToFinished", struct{}{})
	env := expect(t, host, eventError)
	if code := payloadMap(t, env)["code"]; code != "UNKNOWN_COMMAND" {
		t.Fatalf("error code = %v, want UNKNOWN_COMMAND", code)
	}
}

// TestDevCommandHonoredWhenDevModeEnabled verifies a dev-enabled server drives the transition.
func TestDevCommandHonoredWhenDevModeEnabled(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	hub := New(WithDevMode(true))
	srv := httptest.NewServer(testHandler(reg, hub))
	defer srv.Close()

	gameID, _, all := reachPlayWS(t, srv, reg)
	// The Host (all[0]) sends the dev command; dev commands are Host-scoped.
	sendCommand(t, all[0], "devJumpToFinished", struct{}{})
	payload := drainAll(t, eventStageChanged, all...)
	if payload["stage"] != domain.StageFinished.String() {
		t.Fatalf("stage = %v, want finished", payload["stage"])
	}
	if reg.Get(gameID).Stage != domain.StageFinished {
		t.Fatalf("game stage = %v, want finished", reg.Get(gameID).Stage)
	}
}
