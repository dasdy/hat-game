package hub

import (
	"net/http/httptest"
	"testing"

	"github.com/dasdy/hat-game/server/internal/testutil"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
)

// TestWSHostCommandsRejectNonHost is the table-driven negative for the host-authority surface
// (ADR 0007): every host-only command sent by a non-host is answered with NOT_HOST, and the deny
// happens in requireHost before any domain call, so no state mutates. The post-loop assertions
// pin that no-mutation guarantee on the live Game. The cases share one guest connection and run
// sequentially (no t.Run), since the assertions read replies off that single socket in order.
func TestWSHostCommandsRejectNonHost(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	guest, guestID := joinPlayer(t, srv, game.ID, "Theo", host)

	stored := reg.Get(game.ID)
	teamA := stored.Teams[0].ID
	wantTeamCount := len(stored.Teams)
	wantTeamName := stored.Teams[0].Name
	wantFormat := stored.PlayFormat
	wantEntries := stored.EntriesPerPlayer

	cases := []struct {
		name    string
		cmdType string
		payload any
	}{
		{"addTeam", "addTeam", addTeamCmd{Name: "Hackers"}},
		{"removeTeam", "removeTeam", removeTeamCmd{TeamID: teamA}},
		{"renameTeam", "renameTeam", renameTeamCmd{TeamID: teamA, Name: "Renamed"}},
		{"setPlayFormat", "setPlayFormat", setPlayFormatCmd{PlayFormat: domain.PlayFormatFreeForAll.String()}},
		{"lockRoster", "lockRoster", struct{}{}},
		{"updateSettings", "updateSettings", updateSettingsCmd{EntriesPerPlayer: new(4)}},
		{"shuffleAssignments", "shuffleAssignments", shuffleAssignmentsCmd{}},
		{"resetAssignments", "resetAssignments", resetAssignmentsCmd{}},
	}
	for _, tc := range cases {
		sendCommand(t, guest, tc.cmdType, tc.payload)
		if payload := payloadMap(t, expect(t, guest, eventError)); payload["code"] != codeNotHost {
			t.Fatalf("%s error code = %v, want %s", tc.cmdType, payload["code"], codeNotHost)
		}
	}

	assertHostDeniesLeftLobbyUntouched(t, reg.Get(game.ID), guestID, wantTeamCount, wantTeamName, wantFormat, wantEntries)
}

func assertHostDeniesLeftLobbyUntouched(
	t *testing.T, after *domain.Game, guestID string,
	wantTeamCount int, wantTeamName string, wantFormat domain.PlayFormat, wantEntries int,
) {
	t.Helper()
	if after.Stage != domain.StageConfiguration {
		t.Fatalf("Stage = %v, want Configuration (no host command applied)", after.Stage)
	}
	if len(after.Teams) != wantTeamCount {
		t.Fatalf("team count = %d, want unchanged %d", len(after.Teams), wantTeamCount)
	}
	if after.Teams[0].Name != wantTeamName {
		t.Fatalf("team name = %q, want unchanged %q", after.Teams[0].Name, wantTeamName)
	}
	if after.PlayFormat != wantFormat {
		t.Fatalf("PlayFormat = %v, want unchanged %v", after.PlayFormat, wantFormat)
	}
	if after.EntriesPerPlayer != wantEntries {
		t.Fatalf("EntriesPerPlayer = %d, want unchanged %d", after.EntriesPerPlayer, wantEntries)
	}
	for _, player := range after.Players {
		if player.TeamID != "" {
			t.Fatalf("%s TeamID = %q, want unassigned", player.Nickname, player.TeamID)
		}
	}
	if seat := after.PlayerByID(guestID); seat == nil {
		t.Fatalf("guest %s missing from roster", guestID)
	}
}

// TestWSHostCommandsMapDomainErrors covers the deny branches a Host can still hit after passing
// the permission gate: a bad target id is mapped from the domain CommandError to its wire code.
func TestWSHostCommandsMapDomainErrors(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	teamA := reg.Get(game.ID).Teams[0].ID

	cases := []struct {
		name     string
		cmdType  string
		payload  any
		wantCode string
	}{
		// assignTeam guards the player id in the handler before the domain call.
		{"assignTeam unknown player", "assignTeam", assignTeamCmd{PlayerID: "ghost", TeamID: teamA}, "PLAYER_NOT_FOUND"},
		{"renameTeam unknown team", "renameTeam", renameTeamCmd{TeamID: "ghost", Name: "X"}, "TEAM_NOT_FOUND"},
		// A fresh Game sits at the two-team floor, so any removeTeam trips TEAM_BOUNDS first.
		{"removeTeam below floor", "removeTeam", removeTeamCmd{TeamID: teamA}, "TEAM_BOUNDS"},
	}
	for _, tc := range cases {
		sendCommand(t, host, tc.cmdType, tc.payload)
		if payload := payloadMap(t, expect(t, host, eventError)); payload["code"] != tc.wantCode {
			t.Fatalf("%s error code = %v, want %s", tc.cmdType, payload["code"], tc.wantCode)
		}
	}
}

// TestWSCommandsRejectedBeforeJoin covers the requireJoined gate shared by every gameplay handler:
// a connection that completed the snapshot handshake but never joined cannot drive the Game.
func TestWSCommandsRejectedBeforeJoin(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	stranger := dialGame(t, srv, game.ID)
	expect(t, stranger, eventSnapshot)

	cases := []struct {
		name    string
		cmdType string
		payload any
	}{
		{"pickTeam", "pickTeam", teamIDCmd{TeamID: "t1"}},
		{"submitEntry", "submitEntry", submitEntryCmd{Text: "x"}},
		{"startTurn", "startTurn", struct{}{}},
		{"updateSettings", "updateSettings", updateSettingsCmd{EntriesPerPlayer: new(4)}},
	}
	for _, tc := range cases {
		sendCommand(t, stranger, tc.cmdType, tc.payload)
		if payload := payloadMap(t, expect(t, stranger, eventError)); payload["code"] != "NOT_JOINED" {
			t.Fatalf("%s error code = %v, want NOT_JOINED", tc.cmdType, payload["code"])
		}
	}
}
