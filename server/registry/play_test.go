package registry

import (
	"errors"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

func TestStartTurnDrawsEntryAndSetsServerDeadline(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")

	result, err := reg.StartTurn(gameID, players[0].Player.ID)
	if err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if result.Entry.Text == "" {
		t.Fatalf("StartTurn did not draw an Entry for the Describer")
	}
	if result.Turn.Phase != domain.PhaseInProgress.String() {
		t.Fatalf("turn phase = %q, want inProgress", result.Turn.Phase)
	}
	stored := reg.Get(gameID)
	if !stored.Deadline.Equal(now.Add(domain.DefaultTurnDuration)) {
		t.Fatalf("deadline = %v, want %v (server-owned)", stored.Deadline, now.Add(domain.DefaultTurnDuration))
	}
	if len(stored.Hat) != 1 {
		t.Fatalf("hat size after draw = %d, want 1", len(stored.Hat))
	}
}

func TestStartTurnHonorsConfiguredTurnDuration(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	game := mustCreate(t, reg, domain.GameParams{TurnDuration: 3 * time.Second})
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)
	if _, err := reg.SubmitEntry(game.ID, players[0].Player.ID, "Marie Curie"); err != nil {
		t.Fatalf("SubmitEntry: %v", err)
	}
	if _, err := reg.StartPlay(game.ID, asHost(t, reg, game.ID)); err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	if _, err := reg.StartTurn(game.ID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if got := reg.Get(game.ID).Deadline; !got.Equal(now.Add(3 * time.Second)) {
		t.Fatalf("deadline = %v, want %v", got, now.Add(3*time.Second))
	}
}

func TestStartTurnHonorsLobbyConfiguredTurnDuration(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	wantTurn := 90
	if _, err := reg.UpdateSettings(game.ID, asHost(t, reg, game.ID), nil, &wantTurn, nil, nil); err != nil {
		t.Fatalf("UpdateSettings: %v", err)
	}
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)
	if _, err := reg.SubmitEntry(game.ID, players[0].Player.ID, "Marie Curie"); err != nil {
		t.Fatalf("SubmitEntry: %v", err)
	}
	if _, err := reg.StartPlay(game.ID, asHost(t, reg, game.ID)); err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	if _, err := reg.StartTurn(game.ID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	if got := reg.Get(game.ID).Deadline; !got.Equal(now.Add(time.Duration(wantTurn) * time.Second)) {
		t.Fatalf("deadline = %v, want %v", got, now.Add(time.Duration(wantTurn)*time.Second))
	}
}

func TestStartTurnRejectsNonDescriber(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie")

	// players[1] is on the active Team but is not the Describer for this Turn.
	_, err := reg.StartTurn(gameID, players[1].Player.ID)
	assertCommandError(t, err, notDescriberCode)
}

func TestStartTurnRejectsWhenTurnAlreadyActive(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	before := reg.Get(gameID)
	entryID := before.CurrentEntry.ID
	deadline := before.Deadline
	hatSize := len(before.Hat)

	_, err := reg.StartTurn(gameID, describer)
	assertCommandError(t, err, "TURN_ALREADY_ACTIVE")

	after := reg.Get(gameID)
	if after.Phase != domain.PhaseInProgress {
		t.Fatalf("phase = %v, want %v after rejected StartTurn", after.Phase, domain.PhaseInProgress)
	}
	if after.CurrentEntry == nil || after.CurrentEntry.ID != entryID {
		t.Fatal("rejected StartTurn changed the in-hand Entry")
	}
	if !after.Deadline.Equal(deadline) {
		t.Fatalf("deadline = %v, want %v after rejected StartTurn", after.Deadline, deadline)
	}
	if len(after.Hat) != hatSize {
		t.Fatalf("hat size = %d, want %d after rejected StartTurn", len(after.Hat), hatSize)
	}
}

func TestStartTurnRejectsEmptyHat(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg)
	describer := players[0].Player.ID

	_, err := reg.StartTurn(gameID, describer)
	assertCommandError(t, err, "HAT_EMPTY")

	stored := reg.Get(gameID)
	if stored.Phase == domain.PhaseInProgress {
		t.Fatal("rejected StartTurn on empty Hat started the Turn")
	}
	if stored.CurrentEntry != nil {
		t.Fatal("rejected StartTurn on empty Hat drew an Entry")
	}
	if len(stored.Hat) != 0 {
		t.Fatalf("hat size = %d, want 0 after rejected StartTurn", len(stored.Hat))
	}
}

func TestGotItRejectsWithoutActiveTurn(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie")
	describer := players[0].Player.ID

	_, err := reg.GotIt(gameID, describer, "")
	assertCommandError(t, err, "TURN_NOT_ACTIVE")

	stored := reg.Get(gameID)
	if stored.CurrentEntry != nil {
		t.Fatal("rejected GotIt without active Turn consumed or drew an Entry")
	}
	if stored.Scores[teamA] != 0 {
		t.Fatalf("score after rejected GotIt = %d, want 0", stored.Scores[teamA])
	}
}

func TestGotItRejectsNonDescriber(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	before := reg.Get(gameID)
	if before.CurrentEntry == nil {
		t.Fatal("StartTurn did not draw an Entry")
	}
	entryID := before.CurrentEntry.ID

	_, err := reg.GotIt(gameID, players[1].Player.ID, "")
	assertCommandError(t, err, notDescriberCode)

	after := reg.Get(gameID)
	if after.CurrentEntry == nil || after.CurrentEntry.ID != entryID {
		t.Fatal("rejected GotIt by non-describer changed the in-hand Entry")
	}
	if after.Scores[teamA] != 0 {
		t.Fatalf("score after rejected GotIt = %d, want 0", after.Scores[teamA])
	}
}

//nolint:cyclop // one scenario asserts scoring, the next-draw, and the round boundary together
func TestGotItScoresAndDrawsNext(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, teamA, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	first, err := reg.GotIt(gameID, players[0].Player.ID, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if first.Scores[teamA] != 1 {
		t.Fatalf("score after first GotIt = %d, want 1", first.Scores[teamA])
	}
	if first.Boundary != domain.GotItContinue {
		t.Fatalf("Turn ended early with Entries still in the Hat: boundary = %q", first.Boundary)
	}
	if first.NextEntry == nil {
		t.Fatalf("GotIt did not draw the next Entry for the Describer")
	}

	// Scoring the last Entry empties the Hat mid-Turn on a non-final Round: the same unit carries
	// its leftover time into the next Round (issue 75, ADR 0016) — no scoreboard intermission.
	second, err := reg.GotIt(gameID, players[0].Player.ID, "")
	if err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	if second.Scores[teamA] != 2 {
		t.Fatalf("score after second GotIt = %d, want 2", second.Scores[teamA])
	}
	if second.Boundary != domain.GotItEnterRecap {
		t.Fatalf("second GotIt boundary = %q, want enterRecap", second.Boundary)
	}
	confirmed := confirmRecapOK(t, reg, gameID, players[0].Player.ID)
	if confirmed.Boundary != domain.GotItRoundCarry {
		t.Fatalf("recap confirm boundary = %q, want roundCarry", confirmed.Boundary)
	}
	if confirmed.Round != 2 {
		t.Fatalf("carry-over Round = %d, want 2 (next Round)", confirmed.Round)
	}
	if confirmed.IntermissionDeadline != 0 {
		t.Fatalf("carry-over must not open a scoreboard intermission")
	}
	if got := confirmed.RoundScores[0][teamA]; got != 2 {
		t.Fatalf("Round 1 subtotal for teamA = %d, want 2", got)
	}
	// The same Describer keeps the Turn (awaitingStart) with leftover time to resume under Round 2.
	stored := reg.Get(gameID)
	if stored.ActiveTeamID() != teamA || stored.DescriberID != players[0].Player.ID {
		t.Fatalf("carry-over changed the active unit/Describer: team=%q describer=%q",
			stored.ActiveTeamID(), stored.DescriberID)
	}
	if stored.Phase != domain.PhaseAwaitingStart {
		t.Fatalf("carry-over phase = %v, want awaitingStart", stored.Phase)
	}
	if stored.CarryRemaining <= 0 {
		t.Fatalf("carry-over kept no leftover time: %v", stored.CarryRemaining)
	}
}

//nolint:cyclop // timeout path asserts expiry timing, missed log row, recap, and rotation together
func TestTurnTimeoutReturnsEntryAndPassesTurn(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}

	// Within the window nothing expires.
	if got := reg.ExpireTurns(now.Add(domain.DefaultTurnDuration)); len(got) != 0 {
		t.Fatalf("turn expired at the deadline boundary: %v", got)
	}
	// Past the deadline the Turn ends into recap: the in-hand Entry is logged as a missed row and
	// held out of the Hat until confirm (issue 68 — the Describer may still reclassify it), so the
	// Hat has only the one undrawn Entry during recap.
	transitions := reg.ExpireTurns(now.Add(domain.DefaultTurnDuration + time.Second))
	if len(transitions) != 1 || transitions[0].GameID != gameID {
		t.Fatalf("ExpireTurns = %v, want one transition for %q", transitions, gameID)
	}
	if transitions[0].Payload.Reason != domain.RecapReasonTimeout {
		t.Fatalf("turnRecap reason = %v, want timeout", transitions[0].Payload.Reason)
	}
	stored := reg.Get(gameID)
	if len(stored.Hat) != 1 {
		t.Fatalf("hat size during recap = %d, want 1 (missed Entry returns on confirm)", len(stored.Hat))
	}
	if len(stored.TurnLog) != 1 || stored.TurnLog[0].Outcome != domain.TurnOutcomeMissed {
		t.Fatalf("turn log = %v, want one missed row", stored.TurnLog)
	}
	if stored.Phase == domain.PhaseInProgress || stored.Phase != domain.PhaseRecap {
		t.Fatalf("Turn not in recap after timeout")
	}
	if stored.ActiveTeamID() != teamA {
		t.Fatalf("active team before recap confirm = %q, want %q", stored.ActiveTeamID(), teamA)
	}
	// Left as missed, the in-hand Entry returns to the Hat on confirm (no steal) and the Turn
	// passes to the next Team.
	confirmRecapOK(t, reg, gameID, players[0].Player.ID)
	stored = reg.Get(gameID)
	if len(stored.Hat) != 2 {
		t.Fatalf("hat size after confirm = %d, want 2 (missed Entry returned)", len(stored.Hat))
	}
	if stored.ActiveTeamID() != teamB {
		t.Fatalf("active team after timeout = %q, want next team %q", stored.ActiveTeamID(), teamB)
	}
	_ = teamA
}

func TestDescriberRotatesAcrossTurns(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, _ := reachPlay(t, reg, "a", "b", "c", "d")

	// Drive three Turns to timeout and record who described each. Members: teamA = {p0,p1},
	// teamB = {p2,p3}. Round-robin teams with per-team Describer rotation gives p0, p2, p1.
	want := []string{players[0].Player.ID, players[2].Player.ID, players[1].Player.ID}
	deadline := now
	for turn, describerID := range want {
		stored := reg.Get(gameID)
		if stored.DescriberID != describerID {
			t.Fatalf("turn %d describer = %q, want %q", turn, stored.DescriberID, describerID)
		}
		if _, err := reg.StartTurn(gameID, describerID); err != nil {
			t.Fatalf("turn %d StartTurn: %v", turn, err)
		}
		deadline = deadline.Add(domain.DefaultTurnDuration + time.Second)
		expireAndConfirmTurn(t, reg, gameID, deadline)
	}
}

//nolint:cyclop // one scenario asserts the intermission gate, refill, pointer carry, and rotation
func TestRoundEndAutoAdvancesToNextTeam(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")

	res := reachRoundIntermission(t, reg, gameID, "")
	if res.Boundary != domain.GotItRoundEnded {
		t.Fatalf("Round 1 boundary = %q, want roundEnded", res.Boundary)
	}
	stored := reg.Get(gameID)
	if stored.Stage != domain.StagePlay || stored.Round != 1 {
		t.Fatalf("after Round 1 end: stage=%v round=%d, want play/1 (intermission)", stored.Stage, stored.Round)
	}
	if stored.IntermissionUntil.IsZero() {
		t.Fatalf("intermission deadline not set after Round 1")
	}

	// Before the deadline, nothing advances.
	if got := reg.AdvanceIntermissions(now); len(got) != 0 {
		t.Fatalf("intermission advanced early: %d transitions", len(got))
	}
	// After the deadline, Round 2 auto-advances.
	transitions := reg.AdvanceIntermissions(now.Add(domain.DefaultIntermissionDuration + time.Second))
	if len(transitions) != 1 {
		t.Fatalf("AdvanceIntermissions = %d transitions, want 1", len(transitions))
	}
	stored = reg.Get(gameID)
	if stored.Round != 2 {
		t.Fatalf("round after advance = %d, want 2", stored.Round)
	}
	if len(stored.Hat) != 2 {
		t.Fatalf("Hat refilled to %d, want 2 (same Entries)", len(stored.Hat))
	}
	// Pointers carry forward: the next Team (teamB) opens Round 2, its first member describes,
	// and teamA's Turn count ticked.
	if stored.ActiveTeamID() != teamB {
		t.Fatalf("Round 2 active team = %q, want next Team %q", stored.ActiveTeamID(), teamB)
	}
	if stored.DescriberID != players[2].Player.ID {
		t.Fatalf("Round 2 describer = %q, want teamB first member %q", stored.DescriberID, players[2].Player.ID)
	}
	if stored.TeamTurns[teamA] != 1 {
		t.Fatalf("teamA Turn count = %d, want 1 (carried forward)", stored.TeamTurns[teamA])
	}
}

func TestStartNextRoundSkipsIntermission(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")

	if res := reachRoundIntermission(t, reg, gameID, ""); res.Boundary != domain.GotItRoundEnded {
		t.Fatalf("Round 1 boundary = %q, want roundEnded", res.Boundary)
	}
	if got := reg.AdvanceIntermissions(now); len(got) != 0 {
		t.Fatalf("intermission advanced before skip: %d transitions", len(got))
	}

	transition, err := reg.StartNextRound(gameID)
	if err != nil {
		t.Fatalf("StartNextRound: %v", err)
	}
	if transition.Payload.Round != 2 {
		t.Fatalf("payload round = %v, want 2", transition.Payload.Round)
	}
	stored := reg.Get(gameID)
	if stored.Round != 2 {
		t.Fatalf("round after skip = %d, want 2", stored.Round)
	}
	if !stored.IntermissionUntil.IsZero() {
		t.Fatalf("intermission still active after skip")
	}
	if stored.ActiveTeamID() != teamB {
		t.Fatalf("active team = %q, want %q", stored.ActiveTeamID(), teamB)
	}
	if stored.DescriberID != players[2].Player.ID {
		t.Fatalf("describer = %q, want %q", stored.DescriberID, players[2].Player.ID)
	}
}

func TestStartNextRoundRejectsWhenNotInIntermission(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	_ = teamA
	_ = teamB

	_, err := reg.StartNextRound(gameID)
	var cmdErr domain.CommandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != "NOT_IN_INTERMISSION" {
		t.Fatalf("StartNextRound during play = %v, want NOT_IN_INTERMISSION", err)
	}

	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg = withClock(now)
	gameID, _, teamA, teamB = reachPlay(t, reg, "Marie Curie", "Rubber duck")
	_ = teamA
	_ = teamB
	if res := reachRoundIntermission(t, reg, gameID, ""); res.Boundary != domain.GotItRoundEnded {
		t.Fatalf("boundary = %q, want roundEnded", res.Boundary)
	}
	if _, startErr := reg.StartNextRound(gameID); startErr != nil {
		t.Fatalf("first StartNextRound: %v", startErr)
	}
	_, err = reg.StartNextRound(gameID)
	if !errors.As(err, &cmdErr) || cmdErr.Code != "NOT_IN_INTERMISSION" {
		t.Fatalf("second StartNextRound = %v, want NOT_IN_INTERMISSION", err)
	}
}

func TestStartNextRoundRaceWithAdvanceIntermissions(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, _, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	_ = teamA
	_ = teamB
	if res := reachRoundIntermission(t, reg, gameID, ""); res.Boundary != domain.GotItRoundEnded {
		t.Fatalf("boundary = %q, want roundEnded", res.Boundary)
	}

	if _, err := reg.StartNextRound(gameID); err != nil {
		t.Fatalf("StartNextRound: %v", err)
	}
	if got := reg.AdvanceIntermissions(now.Add(domain.DefaultIntermissionDuration + time.Second)); len(got) != 0 {
		t.Fatalf("AdvanceIntermissions after skip = %d transitions, want 0", len(got))
	}
	if reg.Get(gameID).Round != 2 {
		t.Fatalf("round = %d, want 2 (no double advance)", reg.Get(gameID).Round)
	}
}

// Concurrent skip versus auto-advance must advance the Round exactly once.
func TestStartNextRoundConcurrentWithAdvanceIntermissions(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")
	_ = players
	_ = teamA
	_ = teamB
	if res := reachRoundIntermission(t, reg, gameID, ""); res.Boundary != domain.GotItRoundEnded {
		t.Fatalf("boundary = %q, want roundEnded", res.Boundary)
	}

	start := make(chan struct{})
	startErr := make(chan error, 1)
	advanceCount := make(chan int, 1)
	go func() {
		<-start
		_, err := reg.StartNextRound(gameID)
		startErr <- err
	}()
	go func() {
		<-start
		advanceCount <- len(reg.AdvanceIntermissions(now.Add(domain.DefaultIntermissionDuration + time.Second)))
	}()
	close(start)
	err := <-startErr
	advances := <-advanceCount
	if reg.Get(gameID).Round != 2 {
		t.Fatalf("round = %d, want 2 (exactly one advance)", reg.Get(gameID).Round)
	}
	if advances > 1 {
		t.Fatalf("AdvanceIntermissions returned %d, want at most 1", advances)
	}
	if err != nil {
		assertCommandError(t, err, "NOT_IN_INTERMISSION")
		if advances != 1 {
			t.Fatalf("when StartNextRound lost, AdvanceIntermissions = %d, want 1", advances)
		}
	} else if advances != 0 {
		t.Fatalf("when StartNextRound won, AdvanceIntermissions = %d, want 0", advances)
	}
}

// Live Got it / Penalty after the Turn deadline are rejected; recap missed remains the correction path.
func TestGotItRejectedAfterDeadline(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck", "Telescope")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	deadline := reg.Get(gameID).Deadline

	// Equality still allows live scoring (ExpireTurns uses After).
	reg.now = func() time.Time { return deadline }
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt at deadline: %v", err)
	}
	if reg.Get(gameID).Phase != domain.PhaseInProgress {
		t.Fatalf("expected Turn still in progress after non-final GotIt, got %v", reg.Get(gameID).Phase)
	}

	reg.now = func() time.Time { return deadline.Add(time.Second) }
	_, err := reg.GotIt(gameID, describer, "")
	assertCommandError(t, err, "TURN_NOT_ACTIVE")
	_, err = reg.Penalty(gameID, describer)
	assertCommandError(t, err, "TURN_NOT_ACTIVE")
	if reg.Get(gameID).Phase != domain.PhaseInProgress {
		t.Fatal("rejected post-deadline commands must leave the Turn in progress for ExpireTurns")
	}
}

func TestGotItVersusExpireTurnsOneWinner(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck", "Telescope")
	_ = teamA
	_ = teamB
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	deadline := reg.Get(gameID).Deadline
	inHand := reg.Get(gameID).CurrentEntry.ID
	past := deadline.Add(time.Second)
	// Both sides see the same post-deadline clock so they contend for one in-hand Entry.
	reg.now = func() time.Time { return past }

	start := make(chan struct{})
	gotItErr := make(chan error, 1)
	expireCount := make(chan int, 1)
	go func() {
		<-start
		_, err := reg.GotIt(gameID, describer, "")
		gotItErr <- err
	}()
	go func() {
		<-start
		expireCount <- len(reg.ExpireTurns(past))
	}()
	close(start)
	assertExclusiveGotItOrExpire(t, reg.Get(gameID), inHand, <-gotItErr, <-expireCount)
}

func TestPenaltyVersusExpireTurnsOneWinner(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Rubber duck", "Telescope")
	describer := players[0].Player.ID
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	deadline := reg.Get(gameID).Deadline
	inHand := reg.Get(gameID).CurrentEntry.ID
	past := deadline.Add(time.Second)
	reg.now = func() time.Time { return past }

	start := make(chan struct{})
	penaltyErr := make(chan error, 1)
	expireCount := make(chan int, 1)
	go func() {
		<-start
		_, err := reg.Penalty(gameID, describer)
		penaltyErr <- err
	}()
	go func() {
		<-start
		expireCount <- len(reg.ExpireTurns(past))
	}()
	close(start)
	assertExclusiveGotItOrExpire(t, reg.Get(gameID), inHand, <-penaltyErr, <-expireCount)
}

func assertExclusiveGotItOrExpire(
	t *testing.T, stored *domain.Game, inHand string, liveErr error, expires int,
) {
	t.Helper()
	credited, missed := turnLogOutcomes(stored, inHand)
	if credited && missed {
		t.Fatal("same in-hand Entry both Got it and missed")
	}
	assertSingleRaceWinner(t, liveErr, expires, credited)
}

func assertSingleRaceWinner(t *testing.T, liveErr error, expires int, credited bool) {
	t.Helper()
	if expires > 1 {
		t.Fatalf("ExpireTurns returned %d, want at most 1", expires)
	}
	liveOK := liveErr == nil
	switch {
	case liveOK && expires == 1:
		t.Fatal("live command and ExpireTurns both succeeded; want exactly one winner")
	case liveOK && expires == 0 && !credited:
		t.Fatal("live command reported success but did not credit the in-hand Entry")
	case !liveOK && expires == 0:
		t.Fatalf("both failed: live=%v expires=0", liveErr)
	}
}

func turnLogOutcomes(stored *domain.Game, inHand string) (bool, bool) {
	gotCredited := false
	missed := false
	for _, row := range stored.TurnLog {
		if row.EntryID != inHand {
			continue
		}
		switch row.Outcome {
		case domain.TurnOutcomeGot:
			gotCredited = true
		case domain.TurnOutcomeMissed:
			missed = true
		}
	}
	return gotCredited, missed
}

func TestRoundIntermissionHonorsConfiguredDuration(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	game := mustCreate(t, reg, domain.GameParams{IntermissionDuration: 2 * time.Second})
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	lockRosterOK(t, reg, game.ID)
	for _, text := range []string{"Marie Curie", "Rubber duck"} {
		if _, err := reg.SubmitEntry(game.ID, players[0].Player.ID, text); err != nil {
			t.Fatalf("SubmitEntry %q: %v", text, err)
		}
	}
	if _, err := reg.StartPlay(game.ID, asHost(t, reg, game.ID)); err != nil {
		t.Fatalf("StartPlay: %v", err)
	}
	if res := reachRoundIntermission(t, reg, game.ID, ""); res.Boundary != domain.GotItRoundEnded {
		t.Fatalf("boundary = %q, want roundEnded", res.Boundary)
	}
	if got := reg.Get(game.ID).IntermissionUntil; !got.Equal(now.Add(2 * time.Second)) {
		t.Fatalf("intermission until = %v, want %v", got, now.Add(2*time.Second))
	}
}

// TestRoundIntermissionDoesNotExpireTurn guards the round-boundary clock seam: when a Round ends
// in the last seconds of a Turn, the lapsed Turn deadline must not trip ExpireTurns during the
// scoreboard intermission — doing so would double-advance the rotation (once on the phantom turn
// expiry, again on the real auto-advance).
func TestRoundIntermissionDoesNotExpireTurn(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, _, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")

	if res := reachRoundIntermission(t, reg, gameID, ""); res.Boundary != domain.GotItRoundEnded {
		t.Fatalf("Round 1 boundary = %q, want roundEnded", res.Boundary)
	}
	stored := reg.Get(gameID)
	// The Turn is closed the moment the Round ends, so a stale deadline can't reactivate the clock.
	if stored.Phase == domain.PhaseInProgress {
		t.Fatalf("Turn still active during the intermission")
	}

	// Force the original Turn deadline to sit inside the live intermission window (the Round ended
	// just before the Turn would have timed out). A sweep here must leave the intermission alone.
	stored.Deadline = now.Add(-time.Second)
	if got := reg.ExpireTurns(now); len(got) != 0 {
		t.Fatalf("ExpireTurns fired during the intermission: %v", got)
	}
	stored = reg.Get(gameID)
	if stored.Round != 1 || stored.ActiveTeamID() != teamA {
		t.Fatalf("rotation moved during the intermission: round=%d active=%q", stored.Round, stored.ActiveTeamID())
	}

	// The intermission still auto-advances exactly once, to the next Team.
	if got := reg.AdvanceIntermissions(now.Add(domain.DefaultIntermissionDuration + time.Second)); len(got) != 1 {
		t.Fatalf("AdvanceIntermissions = %d transitions, want 1", len(got))
	}
	stored = reg.Get(gameID)
	if stored.Round != 2 || stored.ActiveTeamID() != teamB {
		t.Fatalf("after advance: round=%d active=%q, want 2/%s", stored.Round, stored.ActiveTeamID(), teamB)
	}
}

//nolint:cyclop // a full three-Round playthrough asserts boundaries, cumulative + per-Round scores
func TestPlayThroughAllRoundsFinishes(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, _, teamA, teamB := reachPlay(t, reg, "Marie Curie", "Rubber duck")

	// Each Round is emptied mid-Turn, so teamA carries its leftover time into the next Round and
	// keeps describing (issue 75, ADR 0016): Rounds 1–2 carry over (no intermission, no rotation),
	// Round 3 finishes the Game directly.
	r1 := playRoundToBoundary(t, reg, gameID)
	if r1.Boundary != domain.GotItRoundCarry {
		t.Fatalf("Round 1 boundary = %q, want roundCarry", r1.Boundary)
	}
	r2 := playRoundToBoundary(t, reg, gameID)
	if r2.Boundary != domain.GotItRoundCarry {
		t.Fatalf("Round 2 boundary = %q, want roundCarry", r2.Boundary)
	}

	round3 := playRoundToBoundary(t, reg, gameID)
	if round3.Boundary != domain.GotItFinished {
		t.Fatalf("Round 3 boundary = %q, want finished", round3.Boundary)
	}
	if reg.Get(gameID).Stage != domain.StageFinished {
		t.Fatalf("stage after Round 3 = %v, want finished", reg.Get(gameID).Stage)
	}

	// Cumulative scoring: teamA carried every Round and took all 2 Entries each time -> teamA 6.
	board := round3.Scoreboard
	if board == nil {
		t.Fatalf("finished result carried no scoreboard")
	}
	if board.Cumulative[teamA] != 6 || board.Cumulative[teamB] != 0 {
		t.Fatalf("cumulative = {A:%d B:%d}, want {A:6 B:0}", board.Cumulative[teamA], board.Cumulative[teamB])
	}
	if len(board.PerRound) != 3 {
		t.Fatalf("per-Round subtotals len = %d, want 3", len(board.PerRound))
	}
	want := []struct{ a, b int }{{2, 0}, {2, 0}, {2, 0}}
	for i, w := range want {
		if board.PerRound[i][teamA] != w.a || board.PerRound[i][teamB] != w.b {
			t.Fatalf("Round %d subtotal = {A:%d B:%d}, want {A:%d B:%d}",
				i+1, board.PerRound[i][teamA], board.PerRound[i][teamB], w.a, w.b)
		}
	}
	if len(board.Winners) != 1 || board.Winners[0] != teamA {
		t.Fatalf("winners = %v, want [%s]", board.Winners, teamA)
	}
}

func TestFinishedScoreboardShowsCoWinnersOnTie(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _, teamA, teamB := reachPlay(t, reg, "one", "two")

	// Drive a tie by hand: one Entry to each Team across the Game's Scores, then finish.
	stored := reg.Get(gameID)
	stored.Scores[teamA] = 3
	stored.Scores[teamB] = 3
	sb := scoreboardWire(stored)
	if len(sb.Winners) != 2 {
		t.Fatalf("winners = %v, want both Teams (co-winners)", sb.Winners)
	}
}
