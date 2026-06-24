package main

import "testing"

func TestRecipientPlayerID(t *testing.T) {
	t.Parallel()
	conn := &wsConn{playerID: "p1"}
	if got := conn.recipientPlayerID(); got != "p1" {
		t.Fatalf("recipientPlayerID() = %q, want p1", got)
	}
	conn.activePlayerID = "p2"
	if got := conn.recipientPlayerID(); got != "p2" {
		t.Fatalf("recipientPlayerID() with active = %q, want p2", got)
	}
}

func TestSeatedPlayers(t *testing.T) {
	t.Parallel()
	conn := &wsConn{}
	if got := conn.seatedPlayers(); got != nil {
		t.Fatalf("empty conn seatedPlayers = %v, want nil", got)
	}
	conn.seatPlayer("a")
	conn.seatPlayer("b")
	got := conn.seatedPlayers()
	if len(got) != 2 || got[0] != "a" || got[1] != "b" {
		t.Fatalf("seatedPlayers = %v, want [a b]", got)
	}
}

func TestMayExecuteHostCommand(t *testing.T) {
	t.Parallel()
	conn := &wsConn{}
	conn.seatPlayer("host")
	if !mayExecuteHostCommand(conn, "host") {
		t.Fatal("expected host seat on client to allow Host commands")
	}
	if mayExecuteHostCommand(conn, "other") {
		t.Fatal("expected non-host id to be rejected")
	}
	conn.activePlayerID = "guest"
	if !mayExecuteHostCommand(conn, "host") {
		t.Fatal("expected Host commands while guest is Active when Host is seated (ADR 0007)")
	}
}

func TestMayExecuteAsPlayer(t *testing.T) {
	t.Parallel()
	conn := &wsConn{}
	conn.seatPlayer("alice")
	conn.seatPlayer("bob")
	conn.activePlayerID = "bob"
	if !mayExecuteAsPlayer(conn, "bob") {
		t.Fatal("expected Active Player to act as self")
	}
	if mayExecuteAsPlayer(conn, "alice") {
		t.Fatal("expected non-Active seated Player to be rejected")
	}
}

func TestScopeSnapshotPassthrough(t *testing.T) {
	t.Parallel()
	base := snapshotPayload{ID: "g1", JoinCode: "ABCDE", Stage: "configuration"}
	game := &Game{ID: "g1"}
	got := scopeSnapshot(base, game, "p1")
	if got.ID != base.ID || got.JoinCode != base.JoinCode || got.Stage != base.Stage {
		t.Fatalf("scopeSnapshot changed base: %+v vs %+v", got, base)
	}
}
