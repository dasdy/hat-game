package registry

import (
	"errors"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

func TestJoinAssignsHostToFirstPlayerOnly(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)

	first, err := reg.Join(game.ID, "Mara", "", "")
	if err != nil {
		t.Fatalf("first join: %v", err)
	}
	if !first.Player.IsHost || first.HostID != first.Player.ID {
		t.Fatalf("first player isHost=%v hostID=%q, want host = %q", first.Player.IsHost, first.HostID, first.Player.ID)
	}
	if !first.Player.Connected {
		t.Fatalf("first player should join connected")
	}
	if first.Token == "" {
		t.Fatalf("first join issued an empty rejoin token")
	}

	second, err := reg.Join(game.ID, "Theo", "", "")
	if err != nil {
		t.Fatalf("second join: %v", err)
	}
	if second.Player.IsHost {
		t.Fatalf("second player should not be host")
	}
	if second.HostID != first.Player.ID {
		t.Fatalf("host changed to %q on second join, want %q", second.HostID, first.Player.ID)
	}
}

func TestJoinRejections(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	playing := mustCreate(t, reg)
	reg.Get(playing.ID).Stage = domain.StagePlay
	lobby := mustCreate(t, reg)

	cases := []struct {
		name     string
		gameID   string
		nickname string
		wantCode string
	}{
		{"out of stage", playing.ID, "Mara", "WRONG_STAGE"},
		{"blank nickname", lobby.ID, "   ", "NICKNAME_INVALID"},
		{"unknown game", "nope", "Mara", "GAME_NOT_FOUND"},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			t.Parallel()
			_, err := reg.Join(testCase.gameID, testCase.nickname, "", "")
			var cmdErr domain.CommandError
			if !errors.As(err, &cmdErr) || cmdErr.Code != testCase.wantCode {
				t.Fatalf("join error = %v, want %s", err, testCase.wantCode)
			}
		})
	}
}

func TestDisconnectHoldsSeat(t *testing.T) {
	t.Parallel()
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(created)
	game := mustCreate(t, reg)
	host, _ := reg.Join(game.ID, "Mara", "", "")

	// Disconnect marks the seat held, not removed: the Player stays in the roster, the Host
	// title is untouched, and the drop is timestamped.
	if _, ok := reg.Disconnect(game.ID, host.Player.ID); !ok {
		t.Fatalf("Disconnect reported no change for a connected seat")
	}
	stored := reg.Get(game.ID)
	player := stored.PlayerByID(host.Player.ID)
	if player == nil {
		t.Fatalf("disconnected seat was removed from the roster")
	}
	if player.Connected {
		t.Fatalf("disconnected seat still marked connected")
	}
	if !player.DisconnectedAt.Equal(created) {
		t.Fatalf("DisconnectedAt = %v, want %v", player.DisconnectedAt, created)
	}
	if stored.HostID != host.Player.ID {
		t.Fatalf("Host title moved on a bare disconnect: hostID=%q", stored.HostID)
	}
	// A second disconnect of the same seat is a no-op; an unknown seat reports no change.
	if _, ok := reg.Disconnect(game.ID, host.Player.ID); ok {
		t.Fatalf("second Disconnect of a held seat reported a change")
	}
	if _, ok := reg.Disconnect(game.ID, "ghost"); ok {
		t.Fatalf("Disconnect of an absent seat reported a change")
	}
}

//nolint:cyclop // reclaim path covers stage, token, and roster invariants together
func TestJoinReclaimsSeatByToken(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	host, _ := reg.Join(game.ID, "Mara", "", "")
	reg.Get(game.ID).Stage = domain.StagePlay // reclaim must work in any stage, not just Configuration
	reg.Disconnect(game.ID, host.Player.ID)

	again, err := reg.Join(game.ID, "Mara", host.Token, "")
	if err != nil {
		t.Fatalf("reclaim join: %v", err)
	}
	if !again.Reconnected {
		t.Fatalf("reclaim did not report Reconnected")
	}
	if again.Player.ID != host.Player.ID {
		t.Fatalf("reclaim issued a new id %q, want the held seat %q", again.Player.ID, host.Player.ID)
	}
	if again.Token != host.Token {
		t.Fatalf("reclaim rotated the rejoin token")
	}
	if !again.Player.Connected || !again.Player.IsHost {
		t.Fatalf("reclaimed seat = %+v, want connected host", again.Player)
	}
	if p := reg.Get(game.ID).PlayerByID(host.Player.ID); p == nil || !p.Connected {
		t.Fatalf("reclaim did not clear the disconnected mark")
	}
	if len(reg.Get(game.ID).Players) != 1 {
		t.Fatalf("reclaim created a duplicate seat: roster = %d", len(reg.Get(game.ID).Players))
	}

	// An unknown token with no client key must not mint a seat (ADR 0019).
	if _, err := reg.Join(game.ID, "Theo", "stale-token", ""); err == nil {
		t.Fatalf("stale token mid-Play should reject reclaim")
	} else {
		assertCommandError(t, err, "REJOIN_REJECTED")
	}
}

func TestJoinStaleTokenReclaimsViaClientKey(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	host, err := reg.Join(game.ID, "Mara", "", "browser-1")
	if err != nil {
		t.Fatalf("join: %v", err)
	}
	reg.Disconnect(game.ID, host.Player.ID)

	again, err := reg.Join(game.ID, "Mara", "stale-token", "browser-1")
	if err != nil {
		t.Fatalf("stale token with client key: %v", err)
	}
	if !again.Reconnected || again.Player.ID != host.Player.ID {
		t.Fatalf("reclaim = %+v, want seat %q", again, host.Player.ID)
	}
	if got := len(reg.Get(game.ID).Players); got != 1 {
		t.Fatalf("roster = %d, want 1", got)
	}
}

func TestJoinStaleTokenWithoutClientKeyRejects(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	host, err := reg.Join(game.ID, "Mara", "", "browser-1")
	if err != nil {
		t.Fatalf("join: %v", err)
	}
	before := len(reg.Get(game.ID).Players)

	_, err = reg.Join(game.ID, "Ghost", "stale-token", "other-browser")
	assertCommandError(t, err, "REJOIN_REJECTED")
	if got := len(reg.Get(game.ID).Players); got != before {
		t.Fatalf("roster grew to %d after rejected reclaim", got)
	}
	if p := reg.Get(game.ID).PlayerByID(host.Player.ID); p == nil {
		t.Fatalf("original seat missing")
	}
}

func TestJoinDedupesFirstJoinRaceByClientKey(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)

	mustJoin := func(nick, token, key string) JoinResult {
		t.Helper()
		result, err := reg.Join(game.ID, nick, token, key)
		if err != nil {
			t.Fatalf("join %q: %v", nick, err)
		}
		return result
	}

	// Two tabs of one browser race to first-join before either holds a rejoin token, but they
	// share the same client key. The second join must reclaim the first's seat (issue 19), not
	// mint a duplicate roster seat.
	first := mustJoin("Mara", "", "browser-1")
	second := mustJoin("Mara", "", "browser-1")
	if second.Player.ID != first.Player.ID || !second.Reconnected {
		t.Fatalf("racing join = %+v, want a reclaim of seat %q", second, first.Player.ID)
	}
	if got := len(reg.Get(game.ID).Players); got != 1 {
		t.Fatalf("first-join race inflated the roster to %d, want 1", got)
	}

	// A different browser (different client key) is a genuinely new seat; an empty key never
	// dedupes, so keyless guests each get their own seat.
	third := mustJoin("Theo", "", "browser-2")
	if third.Player.ID == first.Player.ID {
		t.Fatalf("a different client key must mint a new seat")
	}
	mustJoin("Iris", "", "")
	mustJoin("Jonas", "", "")
	if got := len(reg.Get(game.ID).Players); got != 4 {
		t.Fatalf("roster = %d, want 4 (distinct and keyless joins each seat)", got)
	}
}

func TestSweepGraceTransfersHostAfterWindow(t *testing.T) {
	t.Parallel()
	dropped := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(dropped)
	game := mustCreate(t, reg)
	host, _ := reg.Join(game.ID, "Mara", "", "")
	guest, _ := reg.Join(game.ID, "Theo", "", "")
	reg.Disconnect(game.ID, host.Player.ID)

	// Within the grace window the Host is retained.
	if changes := reg.SweepGrace(dropped.Add(GraceWindow)); len(changes) != 0 {
		t.Fatalf("host transferred within grace: %v", changes)
	}
	if reg.Get(game.ID).HostID != host.Player.ID {
		t.Fatalf("host changed within grace")
	}

	// Past the grace window the role hands off to the connected guest.
	changes := reg.SweepGrace(dropped.Add(GraceWindow + time.Second))
	if len(changes) != 1 || changes[0].GameID != game.ID || changes[0].HostID != guest.Player.ID {
		t.Fatalf("grace sweep = %v, want host -> %q", changes, guest.Player.ID)
	}
	if reg.Get(game.ID).HostID != guest.Player.ID {
		t.Fatalf("host = %q after grace, want %q", reg.Get(game.ID).HostID, guest.Player.ID)
	}
	// Idempotent: the new Host is connected, so a later sweep finds nothing to do.
	if changes := reg.SweepGrace(dropped.Add(time.Hour)); len(changes) != 0 {
		t.Fatalf("grace sweep repeated a settled transfer: %v", changes)
	}
}

func TestSweepGraceKeepsHostWhenNoConnectedSuccessor(t *testing.T) {
	t.Parallel()
	dropped := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(dropped)
	game := mustCreate(t, reg)
	host, _ := reg.Join(game.ID, "Mara", "", "")
	guest, _ := reg.Join(game.ID, "Theo", "", "")
	reg.Disconnect(game.ID, host.Player.ID)
	reg.Disconnect(game.ID, guest.Player.ID)

	// Both seats are held: with nobody connected to take over, the role stays put.
	if changes := reg.SweepGrace(dropped.Add(GraceWindow + time.Second)); len(changes) != 0 {
		t.Fatalf("host transferred with no connected successor: %v", changes)
	}
	if reg.Get(game.ID).HostID != host.Player.ID {
		t.Fatalf("host moved with no connected successor")
	}
}

func TestJoinReclaimAfterTransferReturnsAsPlainPlayer(t *testing.T) {
	t.Parallel()
	dropped := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(dropped)
	game := mustCreate(t, reg)
	host, _ := reg.Join(game.ID, "Mara", "", "")
	guest, _ := reg.Join(game.ID, "Theo", "", "")
	reg.Disconnect(game.ID, host.Player.ID)
	reg.SweepGrace(dropped.Add(GraceWindow + time.Second)) // guest is Host now

	// The original Host returns after losing the role: reclaim restores the seat but not the title.
	again, err := reg.Join(game.ID, "Mara", host.Token, "")
	if err != nil {
		t.Fatalf("reclaim after transfer: %v", err)
	}
	if again.Player.IsHost || again.HostID != guest.Player.ID {
		t.Fatalf("returning Host reclaimed the title: isHost=%v hostID=%q", again.Player.IsHost, again.HostID)
	}
}
