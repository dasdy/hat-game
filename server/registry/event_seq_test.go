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
