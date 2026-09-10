package hub

import (
	"net/http/httptest"
	"testing"

	"github.com/dasdy/hat-game/server/internal/testutil"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
	"github.com/gorilla/websocket"
)

// Handler tests for the Host's bulk roster commands (issue 96): shuffleAssignments re-rolls every
// Player onto a Team, resetAssignments returns everyone to the Bench. Both are Host-only,
// Configuration-only and Teams-only, and both fan out one playerTeamChanged per moved Player
// rather than introducing a bulk event.

// teamsLobby is a four-seat Teams lobby with everyone still on the Bench. Its registry pins the
// rotation shuffle to the identity (ADR 0015), so a deal is the shared fixture's
// 4-players-across-2-teams split: Mara and Ada on Team 1, Theo and Boyd on Team 2.
type teamsLobby struct {
	reg    *registry.Registry
	gameID string
	host   *websocket.Conn
	guest  *websocket.Conn
	// all is every connection in the lobby, host first — the recipients of any broadcast.
	all []*websocket.Conn
}

func newTeamsLobby(t *testing.T) teamsLobby {
	t.Helper()
	reg := testutil.WithOrderShuffle(testutil.IdentityOrderShuffle)
	srv := httptest.NewServer(testHandler(reg, New()))
	t.Cleanup(srv.Close)

	game := testutil.MustCreate(t, reg)
	host, _ := joinPlayer(t, srv, game.ID, "Mara")
	theo, _ := joinPlayer(t, srv, game.ID, "Theo", host)
	ada, _ := joinPlayer(t, srv, game.ID, "Ada", host, theo)
	boyd, _ := joinPlayer(t, srv, game.ID, "Boyd", host, theo, ada)
	return teamsLobby{
		reg:    reg,
		gameID: game.ID,
		host:   host,
		guest:  theo,
		all:    []*websocket.Conn{host, theo, ada, boyd},
	}
}

// seating reports the Team name each Player sits on, keyed by nickname.
func (l teamsLobby) seating(t *testing.T) map[string]string {
	t.Helper()
	return teamOf(t, l.reg, l.gameID)
}

// drainTeamChanges reads one playerTeamChanged per seat off every connection, clearing the
// fan-out of a bulk command so a later assertion reads the next event rather than a leftover.
func (l teamsLobby) drainTeamChanges(t *testing.T) {
	t.Helper()
	for _, conn := range l.all {
		readTeamChanges(t, conn, len(l.all))
	}
}

// teamOf reports the Team name each Player sits on, keyed by nickname.
func teamOf(t *testing.T, reg *registry.Registry, gameID string) map[string]string {
	t.Helper()
	game := reg.Get(gameID)
	names := make(map[string]string, len(game.Teams))
	for _, team := range game.Teams {
		names[team.ID] = team.Name
	}
	seating := make(map[string]string, len(game.Players))
	for _, player := range game.Players {
		seating[player.Nickname] = names[player.TeamID]
	}
	return seating
}

// readTeamChanges reads exactly count playerTeamChanged events off one connection, returning the
// Team each named Player landed on.
func readTeamChanges(t *testing.T, conn *websocket.Conn, count int) map[string]string {
	t.Helper()
	moves := make(map[string]string, count)
	for range count {
		payload := payloadMap(t, expect(t, conn, eventPlayerTeamChanged))
		moves[asString(t, payload["playerId"])] = asString(t, payload["teamId"])
	}
	return moves
}

// TestWSShuffleAssignmentsDealsWholeRoster is the happy path: one command seats every Player,
// the fan-out reaches every client, and the deal matches the shared golden split.
func TestWSShuffleAssignmentsDealsWholeRoster(t *testing.T) {
	t.Parallel()
	lobby := newTeamsLobby(t)

	sendCommand(t, lobby.host, "shuffleAssignments", shuffleAssignmentsCmd{})
	for _, conn := range lobby.all {
		moves := readTeamChanges(t, conn, len(lobby.all))
		if len(moves) != len(lobby.all) {
			t.Fatalf("client saw %d distinct moves, want %d", len(moves), len(lobby.all))
		}
		for playerID, teamID := range moves {
			if teamID == "" {
				t.Fatalf("player %s was moved to the Bench, want a Team", playerID)
			}
		}
	}

	want := map[string]string{"Mara": "Team 1", "Theo": "Team 2", "Ada": "Team 1", "Boyd": "Team 2"}
	seating := lobby.seating(t)
	for nickname, teamName := range want {
		if got := seating[nickname]; got != teamName {
			t.Fatalf("%s is on %q, want %q", nickname, got, teamName)
		}
	}
}

// TestWSResetAssignmentsReturnsEveryoneToBench covers the reset happy path, including the empty
// teamId that tells clients the Player is back on the Bench.
func TestWSResetAssignmentsReturnsEveryoneToBench(t *testing.T) {
	t.Parallel()
	lobby := newTeamsLobby(t)

	sendCommand(t, lobby.host, "shuffleAssignments", shuffleAssignmentsCmd{})
	lobby.drainTeamChanges(t)

	sendCommand(t, lobby.host, "resetAssignments", resetAssignmentsCmd{})
	for _, conn := range lobby.all {
		for playerID, teamID := range readTeamChanges(t, conn, len(lobby.all)) {
			if teamID != "" {
				t.Fatalf("player %s moved to %q, want the Bench", playerID, teamID)
			}
		}
	}

	for nickname, teamName := range lobby.seating(t) {
		if teamName != "" {
			t.Fatalf("%s is still on %q, want the Bench", nickname, teamName)
		}
	}
}

// TestWSResetAssignmentsSilentOnUnassignedRoster pins the "only real moves" rule: resetting a
// roster that is already entirely on the Bench broadcasts nothing at all. The follow-up addTeam
// is the probe — if reset had emitted anything, it would arrive before teamAdded.
func TestWSResetAssignmentsSilentOnUnassignedRoster(t *testing.T) {
	t.Parallel()
	lobby := newTeamsLobby(t)

	sendCommand(t, lobby.host, "resetAssignments", resetAssignmentsCmd{})
	sendCommand(t, lobby.host, "addTeam", addTeamCmd{Name: "Probe"})
	expect(t, lobby.host, eventTeamAdded)
}

// TestWSAssignmentCommandsRejectNonHost asserts the host gate on both commands: a guest is
// answered with NOT_HOST and the roster does not move.
func TestWSAssignmentCommandsRejectNonHost(t *testing.T) {
	t.Parallel()
	lobby := newTeamsLobby(t)

	for _, cmdType := range []string{"shuffleAssignments", "resetAssignments"} {
		sendCommand(t, lobby.guest, cmdType, struct{}{})
		if payload := payloadMap(t, expect(t, lobby.guest, eventError)); payload["code"] != codeNotHost {
			t.Fatalf("%s error code = %v, want %s", cmdType, payload["code"], codeNotHost)
		}
	}

	for nickname, teamName := range lobby.seating(t) {
		if teamName != "" {
			t.Fatalf("%s is on %q, want an untouched Bench", nickname, teamName)
		}
	}
}

// TestWSAssignmentCommandsRejectedInFreeForAll asserts the Teams-only guard (ADR 0008): there are
// no Teams to deal onto in Free-for-all, so both commands are refused.
func TestWSAssignmentCommandsRejectedInFreeForAll(t *testing.T) {
	t.Parallel()
	lobby := newTeamsLobby(t)

	sendCommand(t, lobby.host, "setPlayFormat", setPlayFormatCmd{PlayFormat: domain.PlayFormatFreeForAll.String()})
	drainAll(t, eventSettingsChanged, lobby.all...)

	for _, cmdType := range []string{"shuffleAssignments", "resetAssignments"} {
		sendCommand(t, lobby.host, cmdType, struct{}{})
		if payload := payloadMap(t, expect(t, lobby.host, eventError)); payload["code"] != domain.NotTeamsFormatCode {
			t.Fatalf("%s error code = %v, want %s", cmdType, payload["code"], domain.NotTeamsFormatCode)
		}
	}
}

// TestWSAssignmentCommandsRejectedOutsideConfiguration asserts the stage guard: the roster is
// frozen once it locks. Reaching Submission through a shuffle also confirms the deal produces a
// startable roster for an even split.
func TestWSAssignmentCommandsRejectedOutsideConfiguration(t *testing.T) {
	t.Parallel()
	lobby := newTeamsLobby(t)

	sendCommand(t, lobby.host, "shuffleAssignments", shuffleAssignmentsCmd{})
	lobby.drainTeamChanges(t)
	sendCommand(t, lobby.host, "lockRoster", struct{}{})
	drainAll(t, eventStageChanged, lobby.all...)

	for _, cmdType := range []string{"shuffleAssignments", "resetAssignments"} {
		sendCommand(t, lobby.host, cmdType, struct{}{})
		if payload := payloadMap(t, expect(t, lobby.host, eventError)); payload["code"] != "WRONG_STAGE" {
			t.Fatalf("%s error code = %v, want WRONG_STAGE", cmdType, payload["code"])
		}
	}
}
