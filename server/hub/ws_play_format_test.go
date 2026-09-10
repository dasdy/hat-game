package hub

import (
	"net/http/httptest"
	"testing"

	"github.com/dasdy/hat-game/server/internal/testutil"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
)

func TestWSGotItFFACreditsGuesserOverWire(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	guest, guestID := joinPlayer(t, srv, game.ID, "Theo", host)

	sendCommand(t, host, "setPlayFormat", setPlayFormatCmd{PlayFormat: domain.PlayFormatFreeForAll.String()})
	expect(t, host, eventSettingsChanged)
	expect(t, guest, eventSettingsChanged)

	sendCommand(t, host, "lockRoster", struct{}{})
	expect(t, host, eventStageChanged)
	expect(t, guest, eventStageChanged)

	sendCommand(t, host, "submitEntry", submitEntryCmd{Text: "Marie Curie"})
	expect(t, host, eventEntrySubmitted)
	expect(t, guest, eventEntrySubmitted)

	sendCommand(t, host, "startPlay", struct{}{})
	expect(t, host, eventStageChanged)
	expect(t, guest, eventStageChanged)

	// The host opens as Describer (first in rotation); crediting the guest empties the single-Entry
	// Hat mid-Turn, so the Round carries over to the same Describer (issue 75, ADR 0016) with the
	// +2/+1 split keyed by Player ID (issue 17) carried on the turnRecapConfirmed event.
	sendCommand(t, host, "startTurn", struct{}{})
	expect(t, host, eventTurnStarted)
	expect(t, guest, eventTurnStarted)

	sendCommand(t, host, "gotIt", gotItCmd{GuesserID: guestID})
	expect(t, host, eventTurnRecap)
	expect(t, guest, eventTurnRecap)
	sendCommand(t, host, "confirmTurnRecap", struct{}{})
	confirmed := payloadMap(t, expect(t, host, eventTurnRecapConfirmed))
	expect(t, guest, eventTurnRecapConfirmed)
	if round, _ := confirmed["round"].(float64); int(round) != 2 {
		t.Fatalf("carry-over round = %v, want 2", confirmed["round"])
	}
	scores := asObject(t, confirmed["scores"])
	if scores[hostID] != float64(2) {
		t.Fatalf("Describer score = %v, want 2", scores[hostID])
	}
	if scores[guestID] != float64(1) {
		t.Fatalf("Guesser score = %v, want 1", scores[guestID])
	}
}

func TestWSSetPlayFormatBroadcastsSettings(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	guest := dialGame(t, srv, game.ID)
	expect(t, guest, eventSnapshot)
	sendCommand(t, guest, "join", joinCmd{Nickname: "Theo"})
	expect(t, guest, eventWelcome)
	expect(t, guest, eventPlayerJoined)
	expect(t, host, eventPlayerJoined)

	sendCommand(t, host, "setPlayFormat", setPlayFormatCmd{PlayFormat: domain.PlayFormatFreeForAll.String()})
	settings := payloadMap(t, expect(t, host, eventSettingsChanged))
	if settings["playFormat"] != domain.PlayFormatFreeForAll.String() {
		t.Fatalf("settings playFormat = %v, want %q", settings["playFormat"], domain.PlayFormatFreeForAll.String())
	}
	guestSettings := payloadMap(t, expect(t, guest, eventSettingsChanged))
	if guestSettings["playFormat"] != domain.PlayFormatFreeForAll.String() {
		t.Fatalf("guest settings playFormat = %v, want %q",
			guestSettings["playFormat"], domain.PlayFormatFreeForAll.String())
	}
}

func TestWSSetPlayFormatRejectedForNonHost(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	guest, _ := joinPlayer(t, srv, game.ID, "Theo", host)

	sendCommand(t, guest, "setPlayFormat", setPlayFormatCmd{PlayFormat: domain.PlayFormatFreeForAll.String()})
	if payload := payloadMap(t, expect(t, guest, eventError)); payload["code"] != "NOT_HOST" {
		t.Fatalf("error code = %v, want NOT_HOST", payload["code"])
	}
}

func TestWSSetPlayFormatClearsTeamAssignments(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host, hostID := joinPlayer(t, srv, game.ID, "Mara")
	guest, guestID := joinPlayer(t, srv, game.ID, "Theo", host)

	teamID := game.Teams[0].ID
	sendCommand(t, host, "assignTeam", assignTeamCmd{PlayerID: hostID, TeamID: teamID})
	expect(t, host, eventPlayerTeamChanged)
	expect(t, guest, eventPlayerTeamChanged)
	sendCommand(t, host, "assignTeam", assignTeamCmd{PlayerID: guestID, TeamID: teamID})
	expect(t, host, eventPlayerTeamChanged)
	expect(t, guest, eventPlayerTeamChanged)

	sendCommand(t, host, "setPlayFormat", setPlayFormatCmd{PlayFormat: domain.PlayFormatFreeForAll.String()})
	expect(t, host, eventSettingsChanged)
	expect(t, guest, eventSettingsChanged)
	for range 2 {
		cleared := payloadMap(t, expect(t, host, eventPlayerTeamChanged))
		if cleared["teamId"] != "" {
			t.Fatalf("cleared teamId = %v, want empty", cleared["teamId"])
		}
		expect(t, guest, eventPlayerTeamChanged)
	}
}
