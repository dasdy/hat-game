package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"
)

const testWordButerbrod = "бутерброд"
const testWordKosmodrom = "космодром"

// telemetryClock builds a Registry with an identity Hat shuffle (so Entries draw in submission
// order) and a mutable clock, so a test can advance time between a draw and its outcome and thus
// observe non-zero in-hand intervals. Returns the registry and a pointer to the clock to advance.
func telemetryClock(base time.Time) (*Registry, *time.Time) {
	clock := base
	reg := withShuffle(func(_ int, _ func(i, j int)) {}) // identity: keep sealed order
	reg.now = func() time.Time { return clock }
	return reg, &clock
}

// strokesWithPointCounts builds committed strokes whose total point count equals the sum of counts.
func strokesWithPointCounts(counts ...int) []canvasStroke {
	strokes := make([]canvasStroke, len(counts))
	for strokeIdx, pointCount := range counts {
		points := make([]strokePoint, pointCount)
		for pointIdx := range points {
			points[pointIdx] = strokePoint{X: float64(pointIdx) * 0.01, Y: 0.5}
		}
		strokes[strokeIdx] = canvasStroke{
			ID: fmt.Sprintf("s%d", strokeIdx), Color: "#000000", Width: 5, Points: points,
		}
	}
	return strokes
}

func buildStatsForGame(game *Game) *gameStatsWire {
	return game.telemetry.buildGameStats(game.Players, game.SealedEntries)
}

func calloutsByCode(stats *gameStatsWire) map[string]statCalloutWire {
	byCode := map[string]statCalloutWire{}
	if stats == nil {
		return byCode
	}
	for _, callout := range stats.Callouts {
		byCode[callout.Code] = callout
	}
	return byCode
}

// foldTelemetryLog folds a synthetic recap log through the telemetry hook surface (test helper).
func foldTelemetryLog(tel *gameTelemetry, describerID string, log []turnLogEntry) {
	tel.foldTurn(describerID, log)
}

// TestFoldTurnTelemetryRecordsGuessIntervals plays one Turn that guesses two Entries with the clock
// advanced between draws, then confirms recap and checks the folded awards via buildGameStats.
//
//nolint:cyclop // one scenario walks two draws, two guesses, and the folded callouts
func TestFoldTurnTelemetryRecordsGuessIntervals(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 7, 6, 12, 0, 0, 0, time.UTC)
	reg, clock := telemetryClock(base)
	gameID, players, _, _ := reachPlay(t, reg, testWordKosmodrom, "бутерброд")
	describer := reg.Get(gameID).DescriberID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	*clock = base.Add(700 * time.Millisecond)
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt космодром: %v", err)
	}
	*clock = base.Add(3000 * time.Millisecond)
	res, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt бутерброд: %v", err)
	}
	if res.Boundary != gotItEnterRecap {
		t.Fatalf("Boundary = %v, want gotItEnterRecap (Hat emptied mid-Turn)", res.Boundary)
	}
	confirmRecapOK(t, reg, gameID, describer)

	byCode := calloutsByCode(buildStatsForGame(reg.Get(gameID)))
	machine := byCode[statWordMachine]
	if len(machine.Subjects) != 1 || machine.Subjects[0].PlayerID != describer ||
		machine.Value == nil || *machine.Value != 2 {
		t.Fatalf("wordMachine = %+v, want describer with 2 got", machine)
	}
	fastest := byCode[statFastestGuess]
	if len(fastest.Subjects) != 1 || fastest.Subjects[0].Text != testWordKosmodrom ||
		fastest.Value == nil || *fastest.Value != 700 {
		t.Fatalf("fastestGuess = %+v, want космодром/700ms", fastest)
	}
	slowest := byCode[statSlowestGuess]
	if len(slowest.Subjects) != 1 || slowest.Subjects[0].Text != testWordButerbrod ||
		slowest.Value == nil || *slowest.Value != 2300 {
		t.Fatalf("slowestGuess = %+v, want бутерброд/2300ms", slowest)
	}
	worker := byCode[statHardestWorker]
	if len(worker.Subjects) != 1 || worker.Subjects[0].PlayerID != describer ||
		worker.Value == nil || *worker.Value != 1 {
		t.Fatalf("hardestWorker = %+v, want describer/1 turn", worker)
	}
	_ = players
}

// TestTelemetryFoldsConfirmedOutcomeNotLive reverts a live Got it to neutral in recap and confirms
// the folded tally reflects the CONFIRMED (neutral) outcome, not the provisional Got it.
func TestTelemetryFoldsConfirmedOutcomeNotLive(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 7, 6, 12, 0, 0, 0, time.UTC)
	reg, clock := telemetryClock(base)
	gameID, _, _, _ := reachPlay(t, reg, testWordKosmodrom, testWordButerbrod) //nolint:dogsled // game id only
	describer := reg.Get(gameID).DescriberID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	*clock = base.Add(500 * time.Millisecond)
	firstID := reg.Get(gameID).CurrentEntry.ID
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	reg.Get(gameID).Deadline = reg.now().Add(-time.Second)
	if got := reg.ExpireTurns(reg.now()); len(got) != 1 {
		t.Fatalf("ExpireTurns = %d, want 1", len(got))
	}
	rev := turnLogRevisionCmd{EntryID: firstID, Outcome: turnOutcomeNeutral}
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []turnLogRevisionCmd{rev}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmRecapOK(t, reg, gameID, describer)

	byCode := calloutsByCode(buildStatsForGame(reg.Get(gameID)))
	if _, ok := byCode[statWordMachine]; ok {
		t.Fatalf("wordMachine present after neutral correction, want no got credit")
	}
	if _, ok := byCode[statFastestGuess]; ok {
		t.Fatal("fastestGuess present after neutral correction, want no guess credit")
	}
}

// TestTelemetryMissedToGotCorrection times out with an Entry in hand (a missed row) then upgrades it
// to Got it in recap; the confirmed fold must credit the guess via buildGameStats.
//
//nolint:cyclop // one scenario walks timeout, recap revision, confirm, and callout assertions
func TestTelemetryMissedToGotCorrection(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 7, 6, 12, 0, 0, 0, time.UTC)
	reg, clock := telemetryClock(base)
	gameID, _, _, _ := reachPlay(t, reg, "only") //nolint:dogsled // only the game id is needed here
	describer := reg.Get(gameID).DescriberID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	entryID := reg.Get(gameID).CurrentEntry.ID
	*clock = base.Add(4000 * time.Millisecond)
	reg.Get(gameID).Deadline = reg.now().Add(-time.Second)
	if got := reg.ExpireTurns(reg.now()); len(got) != 1 {
		t.Fatalf("ExpireTurns = %d, want 1", len(got))
	}
	rev := turnLogRevisionCmd{EntryID: entryID, Outcome: turnOutcomeGot}
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []turnLogRevisionCmd{rev}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmRecapOK(t, reg, gameID, describer)

	byCode := calloutsByCode(buildStatsForGame(reg.Get(gameID)))
	machine := byCode[statWordMachine]
	if len(machine.Subjects) != 1 || machine.Subjects[0].PlayerID != describer ||
		machine.Value == nil || *machine.Value != 1 {
		t.Fatalf("wordMachine = %+v, want describer/1 got after correction", machine)
	}
	fastest := byCode[statFastestGuess]
	if len(fastest.Subjects) != 1 || fastest.Subjects[0].Text != "only" ||
		fastest.Value == nil || *fastest.Value != 4000 {
		t.Fatalf("fastestGuess = %+v, want only/4000ms", fastest)
	}
}

// TestTelemetryPenaltyHoldExcludedFromGuess penalizes an Entry (Hard mode) so it goes to Penalty
// hold; its interval must not be counted as a guess, only as a draw.
func TestTelemetryPenaltyHoldExcludedFromGuess(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 7, 6, 12, 0, 0, 0, time.UTC)
	reg, clock := telemetryClock(base)
	gameID, _, _, _ := reachPlay(t, reg, testWordKosmodrom, testWordButerbrod) //nolint:dogsled // game id only
	useHardPenalty(t, reg, gameID)
	describer := reg.Get(gameID).DescriberID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	*clock = base.Add(900 * time.Millisecond)
	if _, err := reg.Penalty(gameID, describer); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	reg.Get(gameID).Deadline = reg.now().Add(-time.Second)
	if got := reg.ExpireTurns(reg.now()); len(got) != 1 {
		t.Fatalf("ExpireTurns = %d, want 1", len(got))
	}
	confirmRecapOK(t, reg, gameID, describer)

	byCode := calloutsByCode(buildStatsForGame(reg.Get(gameID)))
	if _, ok := byCode[statFastestGuess]; ok {
		t.Fatal("fastestGuess present for penalized Entry, want no guess credit")
	}
	butter := byCode[statButterfingers]
	if len(butter.Subjects) != 1 || butter.Subjects[0].PlayerID != describer ||
		butter.Value == nil || *butter.Value != 1 {
		t.Fatalf("butterfingers = %+v, want describer/1 (Hard penalty folded)", butter)
	}
}

// TestButterfingersHardPenaltyRevertedNotCounted penalizes an Entry (Hard mode) then corrects the
// penalty to a Got it in recap; because Butterfingers folds from the CONFIRMED log, the reverted
// penalty must not count as a fumble.
func TestButterfingersHardPenaltyRevertedNotCounted(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 7, 6, 12, 0, 0, 0, time.UTC)
	reg, clock := telemetryClock(base)
	gameID, _, _, _ := reachPlay(t, reg, testWordKosmodrom, testWordButerbrod) //nolint:dogsled // game id only
	useHardPenalty(t, reg, gameID)
	describer := reg.Get(gameID).DescriberID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	penalizedID := reg.Get(gameID).CurrentEntry.ID
	*clock = base.Add(900 * time.Millisecond)
	if _, err := reg.Penalty(gameID, describer); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	reg.Get(gameID).Deadline = reg.now().Add(-time.Second)
	if got := reg.ExpireTurns(reg.now()); len(got) != 1 {
		t.Fatalf("ExpireTurns = %d, want 1", len(got))
	}
	rev := turnLogRevisionCmd{EntryID: penalizedID, Outcome: turnOutcomeGot}
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []turnLogRevisionCmd{rev}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmRecapOK(t, reg, gameID, describer)

	if _, ok := calloutsByCode(buildStatsForGame(reg.Get(gameID)))[statButterfingers]; ok {
		t.Fatal("butterfingers present after penalty reverted to Got it, want no fumble credit")
	}
}

// TestButterfingersEasyDiscardCountedLive discards in Easy mode (no recap row) and checks the
// Describer's Butterfingers tally increments live per discard, keyed by the describing Player.
func TestButterfingersEasyDiscardCountedLive(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _, _, _ := reachPlay(t, reg, testWordKosmodrom, testWordButerbrod) //nolint:dogsled // game id only
	describer := reg.Get(gameID).DescriberID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	for i := range 2 {
		if _, err := reg.Penalty(gameID, describer); err != nil {
			t.Fatalf("Penalty (discard %d): %v", i, err)
		}
	}
	butter := calloutsByCode(buildStatsForGame(reg.Get(gameID)))[statButterfingers]
	if len(butter.Subjects) != 1 || butter.Subjects[0].PlayerID != describer ||
		butter.Value == nil || *butter.Value != 2 {
		t.Fatalf("butterfingers = %+v, want describer/2 (two Easy discards counted live)", butter)
	}
}

// TestBuildGameStatsCoWinnersAndExtremes seeds telemetry via foldTurn hooks and checks buildGameStats
// picks co-winner Describers on a tie, the per-Player awards, and the right Entry extremes.
//
//nolint:cyclop,funlen // one scenario asserts every callout plus co-winner ties in a single build
func TestBuildGameStatsCoWinnersAndExtremes(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, testWordKosmodrom, "бутерброд", "парасолька")
	game := reg.Get(gameID)
	tel := &gameTelemetry{}
	tel.reset()

	p0ID, p1ID, p2ID := players[0].Player.ID, players[1].Player.ID, players[2].Player.ID
	foldTelemetryLog(tel, p0ID, []turnLogEntry{
		{Text: testWordKosmodrom, Outcome: turnOutcomeGot, InHandMs: 500},
		{Text: "парасолька", Outcome: turnOutcomeGot, InHandMs: 1500},
	})
	foldTelemetryLog(tel, p1ID, []turnLogEntry{
		{Text: "бутерброд", Outcome: turnOutcomeGot, InHandMs: 18000},
		{Text: "бутерброд", Outcome: turnOutcomeGot, InHandMs: 22000},
	})
	foldTelemetryLog(tel, p2ID, []turnLogEntry{
		{Text: "парасолька", Outcome: turnOutcomeGot, InHandMs: 3000},
	})
	foldTelemetryLog(tel, p2ID, []turnLogEntry{
		{Text: testWordKosmodrom, Outcome: turnOutcomeMissed, InHandMs: 0},
	})
	foldTelemetryLog(tel, p2ID, []turnLogEntry{
		{Text: "бутерброд", Outcome: turnOutcomeMissed, InHandMs: 0},
	})

	stats := tel.buildGameStats(game.Players, game.SealedEntries)
	if stats == nil {
		t.Fatal("buildGameStats = nil, want callouts")
	}
	byCode := calloutsByCode(stats)

	best := byCode[statBestDescriber]
	if len(best.Subjects) != 2 {
		t.Fatalf("bestDescriber subjects = %v, want 2 co-winners", best.Subjects)
	}
	if best.Value == nil || *best.Value != 2 {
		t.Fatalf("bestDescriber value = %v, want 2 (raw Got count)", best.Value)
	}

	quickest := byCode[statQuickestDescriber]
	if len(quickest.Subjects) != 1 || quickest.Subjects[0].PlayerID != p0ID ||
		quickest.Value == nil || *quickest.Value != 1000 {
		t.Fatalf("quickestDescriber = %+v, want player[0]/1000ms avg", quickest)
	}

	sharpest := byCode[statSharpestGuesser]
	if sharpest.Code != "" {
		t.Fatalf("sharpestGuesser = %+v, want omitted in Teams (no Guesser attribution)", sharpest)
	}

	worker := byCode[statHardestWorker]
	if len(worker.Subjects) != 1 || worker.Subjects[0].PlayerID != p2ID ||
		worker.Value == nil || *worker.Value != 3 {
		t.Fatalf("hardestWorker = %+v, want player[2]/3", worker)
	}

	fastest := byCode[statFastestGuess]
	if len(fastest.Subjects) != 1 || fastest.Subjects[0].Text != testWordKosmodrom || *fastest.Value != 500 {
		t.Fatalf("fastestGuess = %+v, want космодром/500", fastest)
	}
	slowest := byCode[statSlowestGuess]
	if slowest.Subjects[0].Text != testWordButerbrod || *slowest.Value != 22000 {
		t.Fatalf("slowestGuess = %+v, want %s/22000", slowest, testWordButerbrod)
	}
	hardest := byCode[statHardestWord]
	if hardest.Subjects[0].Text != testWordButerbrod || *hardest.Value != 20000 {
		t.Fatalf("hardestWord = %+v, want %s/20000 (avg)", hardest, testWordButerbrod)
	}
}

// TestBuildGameStatsNewPlayerAwards seeds telemetry via foldTurn/creditDiscard hooks and checks
// Word Machine co-winners and Butterfingers.
func TestBuildGameStatsNewPlayerAwards(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, testWordKosmodrom, "бутерброд", "парасолька")
	game := reg.Get(gameID)
	tel := &gameTelemetry{}
	tel.reset()

	p0ID, p1ID, p2ID := players[0].Player.ID, players[1].Player.ID, players[2].Player.ID
	foldTelemetryLog(tel, p0ID, []turnLogEntry{
		{Text: testWordKosmodrom, Outcome: turnOutcomeGot, InHandMs: 800},
		{Text: "бутерброд", Outcome: turnOutcomeGot, InHandMs: 200},
	})
	foldTelemetryLog(tel, p1ID, []turnLogEntry{
		{Text: "парасолька", Outcome: turnOutcomeGot, InHandMs: 3000},
		{Text: testWordKosmodrom, Outcome: turnOutcomeGot, InHandMs: 3000},
	})
	foldTelemetryLog(tel, p2ID, []turnLogEntry{
		{Text: "бутерброд", Outcome: turnOutcomeGot, InHandMs: 5000},
	})
	tel.creditDiscard(p2ID)
	tel.creditDiscard(p2ID)
	tel.creditDiscard(p2ID)
	tel.creditDiscard(p2ID)

	stats := tel.buildGameStats(game.Players, game.SealedEntries)
	if stats == nil {
		t.Fatal("buildGameStats = nil, want callouts")
	}
	byCode := calloutsByCode(stats)

	machine := byCode[statWordMachine]
	if len(machine.Subjects) != 2 || machine.Value == nil || *machine.Value != 2 {
		t.Fatalf("wordMachine = %+v, want 2 co-winners / value 2 (raw Got count)", machine)
	}
	butter := byCode[statButterfingers]
	if len(butter.Subjects) != 1 || butter.Subjects[0].PlayerID != p2ID ||
		butter.Value == nil || *butter.Value != 4 {
		t.Fatalf("butterfingers = %+v, want player[2]/4", butter)
	}
}

// TestBuildGameStatsEmptyWhenNoData returns nil so the payload field is omitted for a degenerate
// (no telemetry) Game.
func TestBuildGameStatsEmptyWhenNoData(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _, _, _ := reachPlay(t, reg, "solo") //nolint:dogsled // only the game id is needed here
	game := reg.Get(gameID)
	if stats := game.telemetry.buildGameStats(game.Players, game.SealedEntries); stats != nil {
		t.Fatalf("buildGameStats = %+v, want nil for empty telemetry", stats)
	}
}

// TestStatsForSnapshotOnlyAtFinished guards the Finished-only secrecy boundary: mid-game snapshots
// carry no stats, and the wire recap rows never leak the InHandMs telemetry.
func TestStatsForSnapshotOnlyAtFinished(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _, _, _ := reachPlay(t, reg, testWordKosmodrom) //nolint:dogsled // only the game id is needed here
	game := reg.Get(gameID)
	if game.statsForSnapshot() != nil {
		t.Fatal("statsForSnapshot non-nil during Play, want nil before Finished")
	}
}

// TestTurnLogWireHidesInHandMs verifies the server-internal InHandMs never appears in the marshaled
// recap rows (ADR 0002).
func TestTurnLogWireHidesInHandMs(t *testing.T) {
	t.Parallel()
	game := &Game{
		TurnLog: []turnLogEntry{
			{EntryID: "e1", Text: testWordKosmodrom, Outcome: turnOutcomeGot, InHandMs: 1234567, RemainingMs: 7654321},
		},
	}
	blob, err := json.Marshal(game.turnLogWire())
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if strings.Contains(string(blob), "1234567") || strings.Contains(strings.ToLower(string(blob)), "inhand") {
		t.Fatalf("turnLogWire leaked InHandMs telemetry: %s", blob)
	}
	if strings.Contains(string(blob), "7654321") || strings.Contains(strings.ToLower(string(blob)), "remaining") {
		t.Fatalf("turnLogWire leaked RemainingMs telemetry: %s", blob)
	}
}

// TestBuildGameStatsClutchToughCookieDrawing seeds telemetry via hooks and checks Clutch, Tough
// Cookie, Picasso, and Masterpiece callouts.
//
//nolint:cyclop // one scenario asserts all four new callouts (subjects, co-winners, values) at once
func TestBuildGameStatsClutchToughCookieDrawing(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, testWordKosmodrom, "бутерброд", "парасолька")
	game := reg.Get(gameID)
	tel := &gameTelemetry{}
	tel.reset()

	p0ID, p1ID, p2ID := players[0].Player.ID, players[1].Player.ID, players[2].Player.ID
	foldTelemetryLog(tel, p0ID, []turnLogEntry{
		{Text: testWordKosmodrom, Outcome: turnOutcomeGot, InHandMs: 500, RemainingMs: 500},
		{Text: "бутерброд", Outcome: turnOutcomeGot, InHandMs: 1000, RemainingMs: 1000},
		{Text: "парасолька", Outcome: turnOutcomeGot, InHandMs: 2000, RemainingMs: 3000},
	})
	foldTelemetryLog(tel, p1ID, []turnLogEntry{
		{Text: testWordKosmodrom, Outcome: turnOutcomeGot, InHandMs: 600, RemainingMs: 500},
		{Text: "бутерброд", Outcome: turnOutcomeGot, InHandMs: 700, RemainingMs: 4000},
	})
	foldTelemetryLog(tel, p2ID, []turnLogEntry{
		{Text: "парасолька", Outcome: turnOutcomeMissed, InHandMs: 0},
	})
	tel.captureDrawingPoints(drawingRound, Round2ModeDrawing, testWordKosmodrom, p0ID, 218)
	tel.captureDrawingPoints(drawingRound, Round2ModeDrawing, "бутерброд", p0ID, 87)
	tel.captureDrawingPoints(drawingRound, Round2ModeDrawing, "парасолька", p0ID, 218)
	tel.captureDrawingPoints(drawingRound, Round2ModeDrawing, testWordKosmodrom, p2ID, 342)

	// Extra draws for Tough Cookie (бутерброд needs DrawCount 5).
	foldTelemetryLog(tel, p0ID, []turnLogEntry{
		{Text: "бутерброд", Outcome: turnOutcomeMissed, InHandMs: 0},
		{Text: "бутерброд", Outcome: turnOutcomeMissed, InHandMs: 0},
	})
	foldTelemetryLog(tel, p1ID, []turnLogEntry{
		{Text: "бутерброд", Outcome: turnOutcomeMissed, InHandMs: 0},
	})

	stats := tel.buildGameStats(game.Players, game.SealedEntries)
	if stats == nil {
		t.Fatal("buildGameStats = nil, want callouts")
	}
	byCode := calloutsByCode(stats)

	clutch := byCode[statClutch]
	if len(clutch.Subjects) != 2 || clutch.Value == nil || *clutch.Value != 500 {
		t.Fatalf("clutch = %+v, want 2 co-winners / value 500ms", clutch)
	}
	tough := byCode[statToughCookie]
	if len(tough.Subjects) != 1 || tough.Subjects[0].Text != "бутерброд" || tough.Value == nil || *tough.Value != 5 {
		t.Fatalf("toughCookie = %+v, want бутерброд/5", tough)
	}
	picasso := byCode[statPicasso]
	if len(picasso.Subjects) != 1 || picasso.Subjects[0].PlayerID != p2ID ||
		picasso.Value == nil || *picasso.Value != 342 {
		t.Fatalf("picasso = %+v, want player[2]/342", picasso)
	}
	masterpiece := byCode[statMasterpiece]
	if len(masterpiece.Subjects) != 1 || masterpiece.Subjects[0].Text != testWordKosmodrom ||
		masterpiece.Value == nil || *masterpiece.Value != 342 {
		t.Fatalf("masterpiece = %+v, want космодром/342", masterpiece)
	}
}

// TestDrawingPointCaptureSemantics checks captureDrawingPoints keeps the FINAL-snapshot max, and is
// a no-op outside Drawing mode or with an empty canvas.
//
//nolint:cyclop // one scenario asserts masterpiece, picasso, Charades no-op, and empty capture
func TestDrawingPointCaptureSemantics(t *testing.T) {
	t.Parallel()
	tel := &gameTelemetry{}
	tel.reset()
	describer := "p1"
	players := []*Player{{ID: describer, Nickname: "drawer"}}

	tel.captureDrawingPoints(drawingRound, Round2ModeDrawing, testWordKosmodrom, describer, 10)
	tel.captureDrawingPoints(drawingRound, Round2ModeDrawing, testWordKosmodrom, describer, 4)
	tel.captureDrawingPoints(drawingRound, Round2ModeDrawing, testWordKosmodrom, describer, 25)

	stats := tel.buildGameStats(players, nil)
	masterpiece := calloutsByCode(stats)[statMasterpiece]
	if len(masterpiece.Subjects) != 1 || masterpiece.Subjects[0].Text != testWordKosmodrom ||
		masterpiece.Value == nil || *masterpiece.Value != 25 {
		t.Fatalf("masterpiece = %+v, want космодром/25 (max snapshot)", masterpiece)
	}
	picasso := calloutsByCode(stats)[statPicasso]
	if len(picasso.Subjects) != 1 || picasso.Subjects[0].PlayerID != describer ||
		picasso.Value == nil || *picasso.Value != 25 {
		t.Fatalf("picasso = %+v, want describer/25", picasso)
	}

	tel.captureDrawingPoints(drawingRound, Round2ModeCharades, "бутерброд", describer, 9)
	if stats2 := tel.buildGameStats(players, []hatEntry{{Text: "бутерброд"}}); stats2 != nil {
		if mp := calloutsByCode(stats2)[statMasterpiece]; len(mp.Subjects) > 1 {
			t.Fatal("unexpected extra masterpiece subjects for Charades capture")
		}
	}

	tel.captureDrawingPoints(drawingRound, Round2ModeDrawing, testWordKosmodrom, describer, 0)
	masterpiece2 := calloutsByCode(tel.buildGameStats(players, nil))[statMasterpiece]
	if masterpiece2.Value == nil || *masterpiece2.Value != 25 {
		t.Fatalf("masterpiece after empty capture = %+v, want 25 unchanged", masterpiece2)
	}
}

// TestDrawingPointsCapturedAtWordBoundary proves the capture is wired into drawEntry: the outgoing
// Entry's final point count is recorded just before the buffer is cleared for the next word.
func TestDrawingPointsCapturedAtWordBoundary(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 7, 6, 12, 0, 0, 0, time.UTC)
	reg, _ := telemetryClock(base)
	gameID, players, _, _ := reachPlay(t, reg, testWordKosmodrom, "бутерброд")
	game := reg.Get(gameID)
	game.DescriberID = players[0].Player.ID
	game.Round = drawingRound
	game.Round2Mode = Round2ModeDrawing
	game.CurrentEntry = &hatEntry{Text: testWordKosmodrom}
	game.Strokes = strokesWithPointCounts(3, 3, 3, 3, 3) // 15 points for the in-hand word
	game.Hat = []hatEntry{{Text: "бутерброд"}}

	game.drawEntry(reg.now())

	masterpiece := calloutsByCode(buildStatsForGame(game))[statMasterpiece]
	if len(masterpiece.Subjects) != 1 || masterpiece.Subjects[0].Text != testWordKosmodrom ||
		masterpiece.Value == nil || *masterpiece.Value != 15 {
		t.Fatalf("masterpiece = %+v, want космодром/15 after boundary", masterpiece)
	}
	if len(game.Strokes) != 0 {
		t.Fatalf("Strokes = %d after drawEntry, want 0 (buffer cleared)", len(game.Strokes))
	}
}

// TestClutchExcludesRevertedGot folds the least remaining clock at a confirmed Got it, and a recap
// revert to neutral must drop that row so Clutch never rewards a buzzer that never rang.
func TestClutchExcludesRevertedGot(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 7, 6, 12, 0, 0, 0, time.UTC)
	reg, clock := telemetryClock(base)
	gameID, _, _, _ := reachPlay(t, reg, testWordKosmodrom, testWordButerbrod) //nolint:dogsled // game id only
	game := reg.Get(gameID)
	describer := game.DescriberID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	deadline := reg.Get(gameID).Deadline
	*clock = base.Add(500 * time.Millisecond)
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt first: %v", err)
	}
	*clock = base.Add(3000 * time.Millisecond)
	tightID := reg.Get(gameID).CurrentEntry.ID
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt second: %v", err)
	}
	rev := turnLogRevisionCmd{EntryID: tightID, Outcome: turnOutcomeNeutral}
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []turnLogRevisionCmd{rev}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmRecapOK(t, reg, gameID, describer)

	wantMin := float64(deadline.Sub(base.Add(500 * time.Millisecond)).Milliseconds())
	clutch := calloutsByCode(buildStatsForGame(reg.Get(gameID)))[statClutch]
	if len(clutch.Subjects) != 1 || clutch.Subjects[0].PlayerID != describer ||
		clutch.Value == nil || *clutch.Value != wantMin {
		t.Fatalf("clutch = %+v, want describer/%v (reverted tighter got excluded)", clutch, wantMin)
	}
}
