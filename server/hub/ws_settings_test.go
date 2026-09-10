package hub

import (
	"net/http/httptest"
	"testing"

	"github.com/dasdy/hat-game/server/internal/testutil"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
)

// TestWSUpdateSettingsBroadcastsDelta exercises the happy path of the updateSettings handler:
// a Host changes every knob and both clients receive the settingsChanged delta with the new
// values (handler decode → domain → broadcast).
func TestWSUpdateSettingsBroadcastsDelta(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	guest, _ := joinPlayer(t, srv, game.ID, "Theo", host)

	sendCommand(t, host, "updateSettings", updateSettingsCmd{
		EntriesPerPlayer: new(4),
		TurnDurationSec:  new(45),
		Round2Mode:       new(domain.Round2ModeDrawing.String()),
		PenaltyMode:      new(domain.PenaltyModeHard.String()),
	})
	settings := payloadMap(t, expect(t, host, eventSettingsChanged))
	if settings["entriesPerPlayer"] != float64(4) {
		t.Fatalf("entriesPerPlayer = %v, want 4", settings["entriesPerPlayer"])
	}
	if settings["turnDurationSec"] != float64(45) {
		t.Fatalf("turnDurationSec = %v, want 45", settings["turnDurationSec"])
	}
	if settings["round2Mode"] != domain.Round2ModeDrawing.String() {
		t.Fatalf("round2Mode = %v, want %q", settings["round2Mode"], domain.Round2ModeDrawing.String())
	}
	if settings["penaltyMode"] != domain.PenaltyModeHard.String() {
		t.Fatalf("penaltyMode = %v, want %q", settings["penaltyMode"], domain.PenaltyModeHard.String())
	}
	// The delta fans out to every recipient, not just the Host who sent it.
	guestSettings := payloadMap(t, expect(t, guest, eventSettingsChanged))
	if guestSettings["entriesPerPlayer"] != float64(4) {
		t.Fatalf("guest entriesPerPlayer = %v, want 4", guestSettings["entriesPerPlayer"])
	}
}

// TestWSUpdateSettingsRejectedForNonHost asserts the host-permission gate: a non-host actor is
// answered with NOT_HOST and no settings change.
func TestWSUpdateSettingsRejectedForNonHost(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	guest, _ := joinPlayer(t, srv, game.ID, "Theo", host)

	sendCommand(t, guest, "updateSettings", updateSettingsCmd{EntriesPerPlayer: new(4)})
	if payload := payloadMap(t, expect(t, guest, eventError)); payload["code"] != codeNotHost {
		t.Fatalf("error code = %v, want %s", payload["code"], codeNotHost)
	}
	if got := reg.Get(game.ID).EntriesPerPlayer; got != domain.DefaultEntriesPerPlayer {
		t.Fatalf("EntriesPerPlayer = %d, want unchanged %d", got, domain.DefaultEntriesPerPlayer)
	}
}

// TestWSUpdateSettingsRejectedOutsideConfiguration asserts the domain stage gate maps through to
// the wire: settings are frozen once the roster locks, so an updateSettings during Submission is
// answered with WRONG_STAGE.
func TestWSUpdateSettingsRejectedOutsideConfiguration(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	guest, _ := joinPlayer(t, srv, game.ID, "Theo", host)

	// Free-for-all needs no Team assignments, so two players can lock the roster directly.
	sendCommand(t, host, "setPlayFormat", setPlayFormatCmd{PlayFormat: domain.PlayFormatFreeForAll.String()})
	drainAll(t, eventSettingsChanged, host, guest)
	sendCommand(t, host, "lockRoster", struct{}{})
	drainAll(t, eventStageChanged, host, guest)

	sendCommand(t, host, "updateSettings", updateSettingsCmd{EntriesPerPlayer: new(4)})
	if payload := payloadMap(t, expect(t, host, eventError)); payload["code"] != "WRONG_STAGE" {
		t.Fatalf("error code = %v, want WRONG_STAGE", payload["code"])
	}
}

// TestWSUpdateSettingsRejectsMalformedCommand covers the handler's two pre-domain guards: an empty
// body (no knob set) and an out-of-bounds value, mapping to BAD_COMMAND and SETTINGS_BOUNDS.
func TestWSUpdateSettingsRejectsMalformedCommand(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")

	sendCommand(t, host, "updateSettings", updateSettingsCmd{})
	if payload := payloadMap(t, expect(t, host, eventError)); payload["code"] != "BAD_COMMAND" {
		t.Fatalf("empty body error code = %v, want BAD_COMMAND", payload["code"])
	}

	sendCommand(t, host, "updateSettings", updateSettingsCmd{EntriesPerPlayer: new(domain.MaxEntriesPerPlayer + 1)})
	if payload := payloadMap(t, expect(t, host, eventError)); payload["code"] != domain.SettingsBoundsCode {
		t.Fatalf("out-of-bounds error code = %v, want %q", payload["code"], domain.SettingsBoundsCode)
	}

	sendCommand(t, host, "updateSettings", updateSettingsCmd{PenaltyMode: new("nonsense")})
	if payload := payloadMap(t, expect(t, host, eventError)); payload["code"] != domain.SettingsBoundsCode {
		t.Fatalf("invalid penaltyMode error code = %v, want %q", payload["code"], domain.SettingsBoundsCode)
	}
}
