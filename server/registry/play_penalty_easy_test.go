package registry

import (
	"testing"

	"github.com/dasdy/hat-game/server/domain"
)

// Easy is the default penalty mode (issue 69, ADR 0014): a freshly created Game discards
// frictionlessly with no deduction and no Penalty hold. These tests reach Play without calling
// useHardPenalty, so they exercise the default Easy path.

func TestEasyIsDefaultPenaltyMode(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	if game.PenaltyMode != domain.PenaltyModeEasy {
		t.Fatalf("default PenaltyMode = %v, want Easy", game.PenaltyMode)
	}
}

//nolint:cyclop // one Easy discard setup asserts score, hold, hat return, and recap row together
func TestEasyDiscardNoDeductionHoldOrRecapRow(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	discardedID := reg.Get(gameID).CurrentEntry.ID
	res, err := reg.Penalty(gameID, players[0].Player.ID)
	if err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	if res.Scores[teamA] != 0 {
		t.Fatalf("score after Easy discard = %d, want 0", res.Scores[teamA])
	}
	stored := reg.Get(gameID)
	if got := stored.RoundScores[0][teamA]; got != 0 {
		t.Fatalf("Round 1 subtotal after Easy discard = %d, want 0", got)
	}
	if got := stored.TurnScoreFromLog(); got != 0 {
		t.Fatalf("turn score after Easy discard = %d, want 0", got)
	}
	if stored.Scores[teamA] != 0 {
		t.Fatalf("stored score after Easy discard = %d, want 0", stored.Scores[teamA])
	}
	if len(stored.PenaltyHold) != 0 {
		t.Fatalf("PenaltyHold = %d after Easy discard, want 0", len(stored.PenaltyHold))
	}
	inPlay := hatHasEntryID(stored, discardedID) ||
		(stored.CurrentEntry != nil && stored.CurrentEntry.ID == discardedID)
	if !inPlay {
		t.Fatalf("discarded Entry %q not back in play after Easy discard", discardedID)
	}
	if len(stored.TurnLog) != 0 {
		t.Fatalf("TurnLog = %d rows after Easy discard, want 0", len(stored.TurnLog))
	}
}

// TestEasyDiscardSameEntryRedrawableAndTurnContinues: with a single-Entry Hat, discarding the
// in-hand Entry returns it and it is drawn again the same Turn (you can get the same Entry twice),
// and the Turn continues rather than entering recap — the Easy counterpart of Hard's
// TestPenaltyOnLastHatEntry* / TestPenaltyHoldEntersRecap behavior.
func TestEasyDiscardSameEntryRedrawableAndTurnContinues(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "only")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	discardedID := reg.Get(gameID).CurrentEntry.ID
	res, err := reg.Penalty(gameID, describer)
	if err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	if res.Boundary != domain.GotItContinue {
		t.Fatalf("boundary after Easy discard of last Entry = %v, want continue", res.Boundary)
	}
	stored := reg.Get(gameID)
	if stored.CurrentEntry == nil || stored.CurrentEntry.ID != discardedID {
		t.Fatalf("same Entry not redrawn after Easy discard; got %+v", stored.CurrentEntry)
	}
	if !stored.InTurnProgress() {
		t.Fatalf("Turn ended after Easy discard of last Entry, want still in progress")
	}
}

// TestEasyRecapRejectsPenaltyRevision guards against a client assigning a Penalty outcome during
// recap in an Easy game, where Penalty is not a valid recap outcome (issue 69, ADR 0014).
func TestEasyRecapRejectsPenaltyRevision(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie")
	describer := players[0].Player.ID
	reachRecap(t, reg, gameID, describer)

	got := reg.Get(gameID).TurnLog
	if len(got) == 0 {
		t.Fatalf("expected a recap row to revise")
	}
	_, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{
		{EntryID: got[0].EntryID, Outcome: domain.TurnOutcomePenalty},
	})
	assertCommandError(t, err, "INVALID_OUTCOME")
}
