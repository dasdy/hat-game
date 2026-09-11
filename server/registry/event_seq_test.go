package registry

import "testing"

func TestEventSeqAdvancesWithMutations(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	before := reg.Get(gameID).EventSeq
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	afterStart := reg.Get(gameID).EventSeq
	if afterStart != before+1 {
		t.Fatalf("EventSeq after StartTurn = %d, want %d", afterStart, before+1)
	}
	result, err := reg.GotIt(gameID, players[0].Player.ID, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if result.Seq != afterStart+1 {
		t.Fatalf("GotIt Seq = %d, want %d", result.Seq, afterStart+1)
	}
	if reg.Get(gameID).EventSeq != result.Seq {
		t.Fatalf("stored EventSeq = %d, want %d", reg.Get(gameID).EventSeq, result.Seq)
	}
}

func TestScopedSnapshotSeqMatchesMutation(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	result, err := reg.StartTurn(gameID, players[0].Player.ID)
	if err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	_, seq, ok := reg.ScopedSnapshot(gameID, players[0].Player.ID)
	if !ok {
		t.Fatal("ScopedSnapshot missing")
	}
	if seq != result.Seq {
		t.Fatalf("snapshot seq = %d, want mutation seq %d", seq, result.Seq)
	}
}
