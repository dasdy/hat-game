package registry

import (
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

func TestTurnTimeoutEntersRecapWithoutRotation(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	expireAndConfirmTurn(t, reg, gameID, now.Add(domain.DefaultTurnDuration+time.Second))
	stored := reg.Get(gameID)
	if stored.ActiveTeamID() != teamB {
		t.Fatalf("active team = %q, want %q after recap confirm", stored.ActiveTeamID(), teamB)
	}
	_ = teamA
}

func TestRecapReviseGotToPenaltyRecomputesScore(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if reg.Get(gameID).Phase != domain.PhaseRecap {
		t.Fatal("expected recap after last GotIt")
	}
	_, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{
		{EntryID: reg.Get(gameID).TurnLog[0].EntryID, Outcome: domain.TurnOutcomePenalty},
	})
	if err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Scores[teamA] != -1 {
		t.Fatalf("score after penalty toggle = %d, want -1", confirmed.Scores[teamA])
	}
}

func TestFFARecapReviseGuesser(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players := reachFFAPlay(t, reg, []string{"Mara", "Theo"}, "word")
	mara, theo := players[0].Player.ID, players[1].Player.ID
	if _, err := reg.StartTurn(gameID, mara); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.GotIt(gameID, mara, theo); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	entryID := reg.Get(gameID).TurnLog[0].EntryID
	_, err := reg.ReviseTurnOutcome(gameID, mara, []domain.TurnRevision{
		{EntryID: entryID, Outcome: domain.TurnOutcomeGot, GuesserID: mara},
	})
	assertCommandError(t, err, domain.InvalidCreditCode)
	if _, reviseErr := reg.ReviseTurnOutcome(gameID, mara, []domain.TurnRevision{
		{EntryID: entryID, Outcome: domain.TurnOutcomeGot, GuesserID: theo},
	}); reviseErr != nil {
		t.Fatalf("ReviseTurnOutcome: %v", reviseErr)
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, mara)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Scores[mara] != 2 || confirmed.Scores[theo] != 1 {
		t.Fatalf("scores = mara:%d theo:%d, want 2/1", confirmed.Scores[mara], confirmed.Scores[theo])
	}
}

func TestRecapTimeoutAutoConfirms(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	expireAt := now.Add(domain.DefaultTurnDuration + time.Second)
	reg.ExpireTurns(expireAt)
	if reg.Get(gameID).Phase != domain.PhaseRecap {
		t.Fatal("expected recap after timeout")
	}
	transitions := reg.ExpireRecaps(expireAt.Add(domain.DefaultRecapDuration + time.Second))
	if len(transitions) != 1 {
		t.Fatalf("ExpireRecaps = %d, want 1", len(transitions))
	}
	if reg.Get(gameID).InRecap() {
		t.Fatal("recap still active after auto-confirm")
	}
	if reg.Get(gameID).ActiveTeamID() != teamB {
		t.Fatalf("active team = %q, want %q", reg.Get(gameID).ActiveTeamID(), teamB)
	}
}

func TestTurnTimeoutWithPenaltiesEntersRecapBeforeHatEmpty(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck", "Tesla coil")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.Penalty(gameID, describer); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	stored := reg.Get(gameID)
	if len(stored.Hat) == 0 {
		t.Fatal("Hat should still have Entries after one Penalty on a three-Entry Hat")
	}
	transitions := reg.ExpireTurns(now.Add(domain.DefaultTurnDuration + time.Second))
	if len(transitions) != 1 {
		t.Fatalf("ExpireTurns = %d, want 1", len(transitions))
	}
	if reg.Get(gameID).Phase != domain.PhaseRecap {
		t.Fatal("expected recap when Turn times out with Penalties and Hat not empty")
	}
}

//nolint:cyclop // walks Penalty-hold recap entry through confirm
func TestPenaltyHoldEntersRecapInsteadOfImmediateTurnEnd(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, teamB := reachPlay(t, reg, "only")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	res, err := reg.Penalty(gameID, describer)
	if err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	if res.Boundary != domain.GotItEnterRecap {
		t.Fatalf("boundary = %v, want recap", res.Boundary)
	}
	stored := reg.Get(gameID)
	if stored.Phase != domain.PhaseRecap {
		t.Fatal("expected recap when Hat drawable-empty with Penalty hold")
	}
	if stored.Phase == domain.PhaseInProgress {
		t.Fatal("Turn should not stay active during recap")
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Boundary != domain.GotItContinue {
		t.Fatalf("confirm boundary = %v, want continue", confirmed.Boundary)
	}
	stored = reg.Get(gameID)
	if stored.Round != 1 || !stored.IntermissionUntil.IsZero() {
		t.Fatalf("Round ended early: round=%d intermission=%v", stored.Round, stored.IntermissionUntil)
	}
	if len(stored.Hat) != 1 {
		t.Fatalf("Hat = %d after confirm, want 1 (penalized Entry merged)", len(stored.Hat))
	}
	if stored.ActiveTeamID() != teamB {
		t.Fatalf("active team = %q, want %q after recap confirm", stored.ActiveTeamID(), teamB)
	}
	_ = teamA
}

//nolint:cyclop // walks round-boundary recap revision through confirm
func TestRoundBoundaryRecapRevisePenaltiesContinuesRound(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, teamB := reachPlay(t, reg, "first", "second")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	res, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt first: %v", err)
	}
	if res.Boundary != domain.GotItContinue {
		t.Fatalf("first GotIt boundary = %v, want continue", res.Boundary)
	}
	res, err = reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt second: %v", err)
	}
	if res.Boundary != domain.GotItEnterRecap {
		t.Fatalf("second GotIt boundary = %v, want recap", res.Boundary)
	}
	stored := reg.Get(gameID)
	if stored.RecapPendingBoundary != domain.GotItRoundEnded {
		t.Fatalf("pending boundary = %v, want roundEnded", stored.RecapPendingBoundary)
	}
	revisions := make([]domain.TurnRevision, 0, len(stored.TurnLog))
	for _, row := range stored.TurnLog {
		revisions = append(revisions, domain.TurnRevision{
			EntryID: row.EntryID,
			Outcome: domain.TurnOutcomePenalty,
		})
	}
	if _, err = reg.ReviseTurnOutcome(gameID, describer, revisions); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	var confirmed ConfirmRecapResult
	confirmed, err = reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Boundary != domain.GotItContinue {
		t.Fatalf("confirm boundary = %v, want continue (round not over)", confirmed.Boundary)
	}
	stored = reg.Get(gameID)
	if !stored.IntermissionUntil.IsZero() {
		t.Fatal("Round intermission should not start when penalized Entries return to Hat")
	}
	if len(stored.Hat) != 2 {
		t.Fatalf("Hat = %d after confirm, want 2 Entries back in Hat", len(stored.Hat))
	}
	if stored.ActiveTeamID() != teamB {
		t.Fatalf("active team = %q, want %q after recap confirm", stored.ActiveTeamID(), teamB)
	}
	if confirmed.Scores[teamA] != -2 {
		t.Fatalf("score = %d, want -2 after two Penalties", confirmed.Scores[teamA])
	}
}

//nolint:cyclop // walks Penalty-hold-only Hat through recap entry
func TestPenaltyHoldOnlyHatEntersRecapImmediately(t *testing.T) {
	t.Parallel()
	reg := withShuffle(reverseShuffle)
	gameID, players, teamA, teamB := reachPlay(t, reg, "first", "second")
	useHardPenalty(t, reg, gameID)
	describerA := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describerA); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.Penalty(gameID, describerA); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	res, err := reg.GotIt(gameID, describerA, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if res.Boundary != domain.GotItEnterRecap {
		t.Fatalf("boundary = %v, want recap when Hat is empty and Penalty hold remains", res.Boundary)
	}
	stored := reg.Get(gameID)
	if stored.Phase != domain.PhaseRecap {
		t.Fatal("expected recap when Hat is empty and Penalty hold remains")
	}
	if stored.Phase == domain.PhaseInProgress {
		t.Fatal("Turn clock should stop on recap entry")
	}
	if !stored.Deadline.IsZero() {
		t.Fatal("Turn deadline should be cleared on recap entry")
	}
	if len(stored.Hat) != 0 {
		t.Fatalf("Hat = %d before confirm, want 0 (Entry in Penalty hold)", len(stored.Hat))
	}
	if len(stored.PenaltyHold) != 1 {
		t.Fatalf("PenaltyHold = %d, want 1 Entry held", len(stored.PenaltyHold))
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describerA)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Boundary != domain.GotItContinue {
		t.Fatalf("confirm boundary = %v, want continue", confirmed.Boundary)
	}
	stored = reg.Get(gameID)
	if len(stored.Hat) != 1 {
		t.Fatalf("Hat = %d after confirm, want 1 penalized Entry merged back", len(stored.Hat))
	}
	if reg.Get(gameID).ActiveTeamID() != teamB {
		t.Fatalf("active team = %q, want %q", reg.Get(gameID).ActiveTeamID(), teamB)
	}
	_ = teamA
}

func TestTurnRecapPayloadOmitsLogForNonDescriber(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Secret word")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	res, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if reg.Get(gameID).Phase != domain.PhaseRecap {
		t.Fatal("expected recap after hat emptied")
	}
	if len(res.Log) == 0 || res.Log[0].Text == "" {
		t.Fatal("Describer log should include Entry text")
	}
	// The payload always carries the log now; ScopeEventPayload is what withholds it, so the
	// non-Describer half of this assertion moved onto the gate itself.
	payload := buildTurnRecapPayload(reg.Get(gameID))
	if len(payload.Log) == 0 || payload.Log[0].Text == "" {
		t.Fatal("recap payload log should include Entry text")
	}
	scope := PlayScopeFor(reg.Get(gameID).DescriberID)
	guesser := RecipientView{RecipientPlayerID: "someone-else", Perspective: PerspectiveGuesser}
	scoped, ok := ScopeEventPayload(payload, &scope, guesser).(TurnRecapWire)
	if !ok {
		t.Fatalf("ScopeEventPayload returned %T, want TurnRecapWire", scoped)
	}
	if scoped.Log != nil {
		t.Fatal("non-describer payload must not include log")
	}
}

// reachRecap drives a single-Entry Game into the recap phase: the Describer Starts, scores the lone
// Entry to empty the Hat, and the Turn enters recap awaiting confirm.
func reachRecap(t *testing.T, reg *Registry, gameID, describerID string) {
	t.Helper()
	if _, err := reg.StartTurn(gameID, describerID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.GotIt(gameID, describerID, ""); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if reg.Get(gameID).Phase != domain.PhaseRecap {
		t.Fatal("expected recap after the Hat emptied")
	}
}

func TestRecapCommandsRejectWrongStage(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	// A freshly created Game is in Configuration, never Play: recap commands are out of stage.
	game := mustCreate(t, reg)

	_, confirmErr := reg.ConfirmTurnRecap(game.ID, "anyone")
	assertCommandError(t, confirmErr, "WRONG_STAGE")

	_, reviseErr := reg.ReviseTurnOutcome(game.ID, "anyone", nil)
	assertCommandError(t, reviseErr, "WRONG_STAGE")
}

func TestRecapCommandsRejectNotInRecap(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	// The Turn is in progress, not recap, so the recap commands are rejected before any mutation.
	_, confirmErr := reg.ConfirmTurnRecap(gameID, describer)
	assertCommandError(t, confirmErr, "NOT_IN_RECAP")

	_, reviseErr := reg.ReviseTurnOutcome(gameID, describer, nil)
	assertCommandError(t, reviseErr, "NOT_IN_RECAP")

	if reg.Get(gameID).Phase != domain.PhaseInProgress {
		t.Fatal("rejected recap command changed the Turn phase")
	}
}

func TestRecapCommandsRejectNonDescriber(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie")
	describer := players[0].Player.ID
	reachRecap(t, reg, gameID, describer)
	scoreBefore := reg.Get(gameID).Scores[teamA]

	_, confirmErr := reg.ConfirmTurnRecap(gameID, players[1].Player.ID)
	assertCommandError(t, confirmErr, notDescriberCode)

	_, reviseErr := reg.ReviseTurnOutcome(gameID, players[1].Player.ID, nil)
	assertCommandError(t, reviseErr, notDescriberCode)

	stored := reg.Get(gameID)
	if stored.Phase != domain.PhaseRecap {
		t.Fatal("rejected non-describer recap command left the recap phase")
	}
	if stored.Scores[teamA] != scoreBefore {
		t.Fatalf("rejected non-describer recap command changed the score: %d -> %d", scoreBefore, stored.Scores[teamA])
	}
}

func TestReviseTurnOutcomeRejectsInvalidOutcome(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie")
	describer := players[0].Player.ID
	reachRecap(t, reg, gameID, describer)
	entryID := reg.Get(gameID).TurnLog[0].EntryID

	_, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{
		{EntryID: entryID, Outcome: "bogus"},
	})
	assertCommandError(t, err, "INVALID_OUTCOME")
}

func TestReviseTurnOutcomeRejectsUnknownEntry(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	reachRecap(t, reg, gameID, describer)

	_, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{
		{EntryID: "no-such-entry", Outcome: domain.TurnOutcomePenalty},
	})
	assertCommandError(t, err, "ENTRY_NOT_FOUND")
}

// A mixed revision batch must leave earlier rows untouched when a later revision fails.
func TestReviseTurnOutcomeMixedBatchIsAtomic(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt first: %v", err)
	}
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt second: %v", err)
	}
	stored := reg.Get(gameID)
	if stored.Phase != domain.PhaseRecap || len(stored.TurnLog) != 2 {
		t.Fatalf("expected recap with 2 rows, got phase=%v log=%v", stored.Phase, stored.TurnLog)
	}
	firstID := stored.TurnLog[0].EntryID
	secondID := stored.TurnLog[1].EntryID
	beforeOutcomes := []string{stored.TurnLog[0].Outcome, stored.TurnLog[1].Outcome}
	beforeScores := stored.ScoresCopy()

	_, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{
		{EntryID: firstID, Outcome: domain.TurnOutcomePenalty},
		{EntryID: secondID, Outcome: "bogus"},
	})
	assertCommandError(t, err, "INVALID_OUTCOME")

	after := reg.Get(gameID)
	if after.TurnLog[0].Outcome != beforeOutcomes[0] || after.TurnLog[1].Outcome != beforeOutcomes[1] {
		t.Fatalf("log outcomes = %v/%v after rejected batch, want %v/%v",
			after.TurnLog[0].Outcome, after.TurnLog[1].Outcome, beforeOutcomes[0], beforeOutcomes[1])
	}
	if after.Scores[after.ActiveTeamID()] != beforeScores[after.ActiveTeamID()] {
		t.Fatalf("score changed after rejected batch: got %d want %d",
			after.Scores[after.ActiveTeamID()], beforeScores[after.ActiveTeamID()])
	}
}

// The in-hand Entry at Turn timeout is a "missed" row the Describer may reclassify in recap
// (issue 68): the Guessers may have called it out right as the clock hit zero. Marking it Got it
// credits the score and keeps the Entry out of the Hat (it was guessed, not returned).
//
//nolint:cyclop // one scenario walks timeout, missed→got revision, scoring, Hat, and rotation
func TestRecapReviseMissedToGotCreditsFinalEntry(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	reg.ExpireTurns(now.Add(domain.DefaultTurnDuration + time.Second))
	stored := reg.Get(gameID)
	if stored.Phase != domain.PhaseRecap || len(stored.TurnLog) != 1 ||
		stored.TurnLog[0].Outcome != domain.TurnOutcomeMissed {
		t.Fatalf("expected a recap with one missed row, got phase=%v log=%v", stored.Phase, stored.TurnLog)
	}
	missedID := stored.TurnLog[0].EntryID

	if _, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{
		{EntryID: missedID, Outcome: domain.TurnOutcomeGot},
	}); err != nil {
		t.Fatalf("ReviseTurnOutcome missed→got: %v", err)
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Scores[teamA] != 1 {
		t.Fatalf("score after missed→Got it = %d, want 1", confirmed.Scores[teamA])
	}
	stored = reg.Get(gameID)
	// The credited Entry does not return to the Hat; only the one undrawn Entry remains.
	if len(stored.Hat) != 1 {
		t.Fatalf("hat size after credited timeout = %d, want 1", len(stored.Hat))
	}
	if hatHasEntryID(stored, missedID) {
		t.Fatalf("credited missed Entry %q returned to the Hat", missedID)
	}
	if stored.ActiveTeamID() != teamB {
		t.Fatalf("active team after confirm = %q, want %q", stored.ActiveTeamID(), teamB)
	}
	_ = teamA
}

// When the final undrawn Entry times out in hand and the Describer credits it in recap, the Hat
// is left empty, so confirm ends the Round instead of continuing the Turn (issue 68): the recap
// boundary is recomputed from the settled Hat, not the timeout's optimistic "continue".
func TestRecapMissedToGotOnLastEntryEndsRound(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, teamA, _ := reachPlay(t, reg, "only")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	reg.ExpireTurns(now.Add(domain.DefaultTurnDuration + time.Second))
	stored := reg.Get(gameID)
	missedID := stored.TurnLog[0].EntryID
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{
		{EntryID: missedID, Outcome: domain.TurnOutcomeGot},
	}); err != nil {
		t.Fatalf("ReviseTurnOutcome missed→got: %v", err)
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Boundary != domain.GotItRoundEnded {
		t.Fatalf("boundary = %v, want GotItRoundEnded (Hat emptied by the credited Entry)", confirmed.Boundary)
	}
	if confirmed.Scores[teamA] != 1 {
		t.Fatalf("score = %d, want 1", confirmed.Scores[teamA])
	}
	stored = reg.Get(gameID)
	if stored.IntermissionUntil.IsZero() {
		t.Fatalf("expected a scoreboard intermission after the Round ended")
	}
}

func TestRecapReviseGotToNeutralReversesAwardAndReturnsToHat(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, teamB := reachPlay(t, reg, "Marie Curie")
	describer := players[0].Player.ID
	reachRecap(t, reg, gameID, describer) // Got it on the only Entry: +1, Hat empty, recap
	if reg.Get(gameID).Scores[teamA] != 1 {
		t.Fatalf("score after Got it = %d, want 1", reg.Get(gameID).Scores[teamA])
	}
	entryID := reg.Get(gameID).TurnLog[0].EntryID

	if _, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{
		{EntryID: entryID, Outcome: domain.TurnOutcomeNeutral},
	}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Scores[teamA] != 0 {
		t.Fatalf("score after Got it→neutral = %d, want 0 (award reversed)", confirmed.Scores[teamA])
	}
	stored := reg.Get(gameID)
	if len(stored.Hat) != 1 {
		t.Fatalf("hat size after neutral = %d, want 1 (Entry back in Hat)", len(stored.Hat))
	}
	// The Entry returning to the Hat keeps the Round alive: rotation advances to the next Team.
	if stored.Round != 1 || stored.ActiveTeamID() != teamB {
		t.Fatalf("after neutral confirm: round=%d team=%q, want round 1 team %q", stored.Round, stored.ActiveTeamID(), teamB)
	}
}

func TestRecapRevisePenaltyToNeutralReversesDeductionUnrestricted(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie")
	useHardPenalty(t, reg, gameID)
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.Penalty(gameID, describer); err != nil { // last Hat Entry → recap, −1
		t.Fatalf("Penalty: %v", err)
	}
	entryID := reg.Get(gameID).TurnLog[0].EntryID
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{
		{EntryID: entryID, Outcome: domain.TurnOutcomeNeutral},
	}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, describer)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Scores[teamA] != 0 {
		t.Fatalf("score after Penalty→neutral = %d, want 0 (−1 reversed)", confirmed.Scores[teamA])
	}
	stored := reg.Get(gameID)
	if len(stored.PenaltyHold) != 0 {
		t.Fatalf("penalty hold after neutral = %d, want 0", len(stored.PenaltyHold))
	}
	// The Entry returns to the Hat: a neutral revision lifts the Penalty and its −1. Penalized
	// Entries carry no draw restriction (ADR 0018), so nothing lingers on the Hat or sealed pool.
	if !hatHasEntryID(stored, entryID) {
		t.Fatalf("Entry %q not returned to the Hat after Penalty→neutral", entryID)
	}
}

func TestFFARecapReviseGotToNeutralReversesGuesserCredit(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players := reachFFAPlay(t, reg, []string{"Mara", "Theo"}, "word")
	mara, theo := players[0].Player.ID, players[1].Player.ID
	if _, err := reg.StartTurn(gameID, mara); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if _, err := reg.GotIt(gameID, mara, theo); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	stored := reg.Get(gameID)
	if stored.Scores[mara] != 2 || stored.Scores[theo] != 1 {
		t.Fatalf("after FFA Got it: mara=%d theo=%d, want 2/1", stored.Scores[mara], stored.Scores[theo])
	}
	entryID := stored.TurnLog[0].EntryID

	if _, err := reg.ReviseTurnOutcome(gameID, mara, []domain.TurnRevision{
		{EntryID: entryID, Outcome: domain.TurnOutcomeNeutral},
	}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmed, err := reg.ConfirmTurnRecap(gameID, mara)
	if err != nil {
		t.Fatalf("ConfirmTurnRecap: %v", err)
	}
	if confirmed.Scores[mara] != 0 || confirmed.Scores[theo] != 0 {
		// Both the Describer +2 and the Guesser +1 are reversed.
		t.Fatalf("after FFA Got it→neutral: mara=%d theo=%d, want 0/0", confirmed.Scores[mara], confirmed.Scores[theo])
	}
	if len(reg.Get(gameID).Hat) != 1 {
		t.Fatalf("hat after FFA neutral = %d, want 1", len(reg.Get(gameID).Hat))
	}
}

func TestConfirmTurnRecapVersusExpireRecapsOneWinner(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if got := reg.ExpireTurns(now.Add(domain.DefaultTurnDuration + time.Second)); len(got) != 1 {
		t.Fatalf("ExpireTurns = %d, want 1", len(got))
	}
	deadline := reg.Get(gameID).RecapDeadline
	past := deadline.Add(time.Second)
	reg.now = func() time.Time { return past }

	start := make(chan struct{})
	confirmErr := make(chan error, 1)
	expireCount := make(chan int, 1)
	go func() {
		<-start
		_, err := reg.ConfirmTurnRecap(gameID, describer)
		confirmErr <- err
	}()
	go func() {
		<-start
		expireCount <- len(reg.ExpireRecaps(past))
	}()
	close(start)

	err := <-confirmErr
	expires := <-expireCount
	stored := reg.Get(gameID)
	if stored.InRecap() {
		t.Fatal("recap still open after confirm vs ExpireRecaps")
	}
	if err == nil && expires == 1 {
		t.Fatal("ConfirmTurnRecap and ExpireRecaps both succeeded")
	}
	if err != nil && expires == 0 {
		t.Fatalf("both failed: confirm=%v expires=0", err)
	}
	if expires > 1 {
		t.Fatalf("ExpireRecaps returned %d, want at most 1", expires)
	}
}
