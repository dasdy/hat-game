package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"
)

const testWordButerbrod = "бутерброд"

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
func strokesWithPointCounts(counts ...int) []strokeWire {
	strokes := make([]strokeWire, len(counts))
	for strokeIdx, pointCount := range counts {
		points := make([]strokePoint, pointCount)
		for pointIdx := range points {
			points[pointIdx] = strokePoint{X: float64(pointIdx) * 0.01, Y: 0.5}
		}
		strokes[strokeIdx] = strokeWire{
			ID: fmt.Sprintf("s%d", strokeIdx), Color: "#000000", Width: 5, Points: points,
		}
	}
	return strokes
}

// TestFoldTurnTelemetryRecordsGuessIntervals plays one Turn that guesses two Entries with the clock
// advanced between draws, then confirms recap and checks the folded per-Entry and per-Describer
// tallies.
//
//nolint:cyclop // one scenario walks two draws, two guesses, and the folded per-Entry/Describer tallies
func TestFoldTurnTelemetryRecordsGuessIntervals(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 7, 6, 12, 0, 0, 0, time.UTC)
	reg, clock := telemetryClock(base)
	gameID, _, _, _ := reachPlay(t, reg, "космодром", "бутерброд") //nolint:dogsled // only the game id is needed here
	describer := reg.Get(gameID).DescriberID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	// космодром drawn at base; guessed 700ms later.
	*clock = base.Add(700 * time.Millisecond)
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt космодром: %v", err)
	}
	// бутерброд drawn at base+700ms; guessed at base+3000ms => 2300ms in hand.
	*clock = base.Add(3000 * time.Millisecond)
	res, err := reg.GotIt(gameID, describer, "")
	if err != nil {
		t.Fatalf("GotIt бутерброд: %v", err)
	}
	if res.Boundary != gotItEnterRecap {
		t.Fatalf("Boundary = %v, want gotItEnterRecap (Hat emptied mid-Turn)", res.Boundary)
	}
	// Fold happens at confirm.
	confirmRecapOK(t, reg, gameID, describer)

	game := reg.Get(gameID)
	kosmo := game.EntryStats["космодром"]
	if kosmo == nil || kosmo.GuessCount != 1 || kosmo.SumGuessMs != 700 ||
		kosmo.FastestMs != 700 || kosmo.SlowestMs != 700 {
		t.Fatalf("космодром telemetry = %+v, want one 700ms guess", kosmo)
	}
	buter := game.EntryStats["бутерброд"]
	if buter == nil || buter.GuessCount != 1 || buter.SumGuessMs != 2300 {
		t.Fatalf("бутерброд telemetry = %+v, want one 2300ms guess", buter)
	}
	d := game.DescriberStats[describer]
	if d == nil || d.GotCount != 2 || d.TurnsDescribed != 1 {
		t.Fatalf("describer telemetry = %+v, want GotCount 2 / TurnsDescribed 1", d)
	}
}

// TestTelemetryFoldsConfirmedOutcomeNotLive reverts a live Got it to neutral in recap and confirms
// the folded tally reflects the CONFIRMED (neutral) outcome, not the provisional Got it.
func TestTelemetryFoldsConfirmedOutcomeNotLive(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 7, 6, 12, 0, 0, 0, time.UTC)
	reg, clock := telemetryClock(base)
	gameID, _, _, _ := reachPlay(t, reg, "космодром", "бутерброд") //nolint:dogsled // only the game id is needed here
	describer := reg.Get(gameID).DescriberID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	*clock = base.Add(500 * time.Millisecond)
	firstID := reg.Get(gameID).CurrentEntry.ID
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	// Time out the Turn so it enters recap with the second Entry as an editable missed row.
	reg.Get(gameID).Deadline = reg.now().Add(-time.Second)
	if got := reg.ExpireTurns(reg.now()); len(got) != 1 {
		t.Fatalf("ExpireTurns = %d, want 1", len(got))
	}
	// Correct the live Got it to neutral (no result).
	rev := turnLogRevisionCmd{EntryID: firstID, Outcome: turnOutcomeNeutral}
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []turnLogRevisionCmd{rev}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmRecapOK(t, reg, gameID, describer)

	game := reg.Get(gameID)
	if stat := game.EntryStats["космодром"]; stat == nil || stat.GuessCount != 0 || stat.DrawCount != 1 {
		t.Fatalf("космодром telemetry = %+v, want no guesses but one draw (neutral)", stat)
	}
	if d := game.DescriberStats[describer]; d == nil || d.GotCount != 0 {
		t.Fatalf("describer GotCount = %v, want 0 after neutral correction", d)
	}
}

// TestTelemetryMissedToGotCorrection times out with an Entry in hand (a missed row) then upgrades it
// to Got it in recap; the confirmed fold must credit the guess (GotCount + SumGotMs), not the
// discarded missed row.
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

	game := reg.Get(gameID)
	if stat := game.EntryStats["only"]; stat == nil || stat.GuessCount != 1 || stat.SumGuessMs != 4000 {
		t.Fatalf("only telemetry = %+v, want one 4000ms guess after correction", stat)
	}
	if d := game.DescriberStats[describer]; d == nil || d.GotCount != 1 || d.SumGotMs != 4000 {
		t.Fatalf("describer telemetry = %+v, want GotCount 1 / SumGotMs 4000", d)
	}
}

// TestTelemetryPenaltyHoldExcludedFromGuess penalizes an Entry (Hard mode) so it goes to Penalty
// hold; its interval must not be counted as a guess, only as a draw.
func TestTelemetryPenaltyHoldExcludedFromGuess(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 7, 6, 12, 0, 0, 0, time.UTC)
	reg, clock := telemetryClock(base)
	gameID, _, _, _ := reachPlay(t, reg, "космодром", "бутерброд") //nolint:dogsled // only the game id is needed here
	useHardPenalty(t, reg, gameID)
	describer := reg.Get(gameID).DescriberID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	*clock = base.Add(900 * time.Millisecond)
	if _, err := reg.Penalty(gameID, describer); err != nil {
		t.Fatalf("Penalty: %v", err)
	}
	// End the Turn (the other Entry now in hand times out as a missed row).
	reg.Get(gameID).Deadline = reg.now().Add(-time.Second)
	if got := reg.ExpireTurns(reg.now()); len(got) != 1 {
		t.Fatalf("ExpireTurns = %d, want 1", len(got))
	}
	confirmRecapOK(t, reg, gameID, describer)

	game := reg.Get(gameID)
	if stat := game.EntryStats["космодром"]; stat == nil || stat.GuessCount != 0 || stat.DrawCount != 1 {
		t.Fatalf("penalized космодром telemetry = %+v, want 0 guesses / 1 draw", stat)
	}
	// Hard-mode Penalty folds into the Describer's Butterfingers tally from the confirmed log.
	if d := game.DescriberStats[describer]; d == nil || d.PenaltyCount != 1 {
		t.Fatalf("describer PenaltyCount = %+v, want 1 (Hard penalty folded)", d)
	}
}

// TestButterfingersHardPenaltyRevertedNotCounted penalizes an Entry (Hard mode) then corrects the
// penalty to a Got it in recap; because Butterfingers folds from the CONFIRMED log, the reverted
// penalty must not count as a fumble.
func TestButterfingersHardPenaltyRevertedNotCounted(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 7, 6, 12, 0, 0, 0, time.UTC)
	reg, clock := telemetryClock(base)
	gameID, _, _, _ := reachPlay(t, reg, "космодром", "бутерброд") //nolint:dogsled // only the game id is needed here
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
	// Revise the penalty back to a Got it before confirm.
	rev := turnLogRevisionCmd{EntryID: penalizedID, Outcome: turnOutcomeGot}
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []turnLogRevisionCmd{rev}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmRecapOK(t, reg, gameID, describer)

	if d := reg.Get(gameID).DescriberStats[describer]; d == nil || d.PenaltyCount != 0 {
		t.Fatalf("describer PenaltyCount = %+v, want 0 (penalty reverted to Got it)", d)
	}
}

// TestButterfingersEasyDiscardCountedLive discards in Easy mode (no recap row) and checks the
// Describer's Butterfingers tally increments live per discard, keyed by the describing Player.
func TestButterfingersEasyDiscardCountedLive(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _, _, _ := reachPlay(t, reg, "космодром", "бутерброд") //nolint:dogsled // only the game id is needed here
	describer := reg.Get(gameID).DescriberID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	// Two Easy discards: the Entry returns to the Hat and is redrawable, each fumble counting once.
	for i := range 2 {
		if _, err := reg.Penalty(gameID, describer); err != nil {
			t.Fatalf("Penalty (discard %d): %v", i, err)
		}
	}
	if d := reg.Get(gameID).DescriberStats[describer]; d == nil || d.PenaltyCount != 2 {
		t.Fatalf("describer PenaltyCount = %+v, want 2 (two Easy discards counted live)", d)
	}
}

// TestBuildGameStatsCoWinnersAndExtremes seeds telemetry directly and checks buildGameStats picks
// co-winner Describers on a tie, the per-Player awards, and the right Entry extremes.
//
//nolint:cyclop,funlen // one scenario asserts every callout plus co-winner ties in a single build
func TestBuildGameStatsCoWinnersAndExtremes(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "космодром", "бутерброд", "парасолька")
	game := reg.Get(gameID)
	game.ensureTelemetry()

	// player[0] & player[1] tie on Got/Turn ratio (2/1 each) => Best Describer co-winners.
	// player[0] is quickest (avg 1000ms), player[1] is sharpest guesser (3), player[2] worked most (3 Turns).
	game.DescriberStats[players[0].Player.ID] = &describerTelemetry{
		GotCount: 2, TurnsDescribed: 1, SumGotMs: 2000, GuessedCount: 1,
	}
	game.DescriberStats[players[1].Player.ID] = &describerTelemetry{
		GotCount: 2, TurnsDescribed: 1, SumGotMs: 8000, GuessedCount: 3,
	}
	game.DescriberStats[players[2].Player.ID] = &describerTelemetry{GotCount: 1, TurnsDescribed: 3, SumGotMs: 5000}

	// Entry extremes: космодром fastest, бутерброд slowest & hardest average.
	game.EntryStats["космодром"] = &entryTelemetry{GuessCount: 1, SumGuessMs: 500, FastestMs: 500, SlowestMs: 500}
	game.EntryStats["бутерброд"] = &entryTelemetry{GuessCount: 2, SumGuessMs: 40000, FastestMs: 18000, SlowestMs: 22000}
	game.EntryStats["парасолька"] = &entryTelemetry{GuessCount: 1, SumGuessMs: 3000, FastestMs: 3000, SlowestMs: 3000}

	stats := game.buildGameStats()
	if stats == nil {
		t.Fatal("buildGameStats = nil, want callouts")
	}
	byCode := map[string]statCalloutWire{}
	for _, callout := range stats.Callouts {
		byCode[callout.Code] = callout
	}

	best := byCode[statBestDescriber]
	if len(best.Subjects) != 2 {
		t.Fatalf("bestDescriber subjects = %v, want 2 co-winners", best.Subjects)
	}
	if best.Value == nil || *best.Value != 2 {
		t.Fatalf("bestDescriber value = %v, want 2 (raw Got count)", best.Value)
	}

	quickest := byCode[statQuickestDescriber]
	if len(quickest.Subjects) != 1 || quickest.Subjects[0].PlayerID != players[0].Player.ID ||
		quickest.Value == nil || *quickest.Value != 1000 {
		t.Fatalf("quickestDescriber = %+v, want player[0]/1000ms avg", quickest)
	}

	sharpest := byCode[statSharpestGuesser]
	if len(sharpest.Subjects) != 1 || sharpest.Subjects[0].PlayerID != players[1].Player.ID ||
		sharpest.Value == nil || *sharpest.Value != 3 {
		t.Fatalf("sharpestGuesser = %+v, want player[1]/3", sharpest)
	}

	worker := byCode[statHardestWorker]
	if len(worker.Subjects) != 1 || worker.Subjects[0].PlayerID != players[2].Player.ID ||
		worker.Value == nil || *worker.Value != 3 {
		t.Fatalf("hardestWorker = %+v, want player[2]/3", worker)
	}

	fastest := byCode[statFastestGuess]
	if len(fastest.Subjects) != 1 || fastest.Subjects[0].Text != "космодром" || *fastest.Value != 500 {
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

// TestBuildGameStatsNewPlayerAwards seeds telemetry directly and checks the three new player-subject
// awards: Word Machine (raw Got count, co-winners on a tie), Lightning Guesser (min average guess
// time as Guesser), and Butterfingers (most fumbles).
//
//nolint:cyclop // one scenario asserts all three new callouts (subjects, co-winners, values) at once
func TestBuildGameStatsNewPlayerAwards(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "космодром", "бутерброд", "парасолька")
	game := reg.Get(gameID)
	game.ensureTelemetry()

	// player[0] & player[1] tie on raw Got count (2) => Word Machine co-winners. player[0] is the
	// fastest Guesser (avg 800ms vs player[1]'s 3000ms). player[2] fumbled most (PenaltyCount 4).
	game.DescriberStats[players[0].Player.ID] = &describerTelemetry{
		GotCount: 2, GuessedCount: 1, SumGuessedMs: 800, PenaltyCount: 1,
	}
	game.DescriberStats[players[1].Player.ID] = &describerTelemetry{
		GotCount: 2, GuessedCount: 3, SumGuessedMs: 9000,
	}
	game.DescriberStats[players[2].Player.ID] = &describerTelemetry{
		GotCount: 1, PenaltyCount: 4,
	}

	stats := game.buildGameStats()
	if stats == nil {
		t.Fatal("buildGameStats = nil, want callouts")
	}
	byCode := map[string]statCalloutWire{}
	for _, callout := range stats.Callouts {
		byCode[callout.Code] = callout
	}

	machine := byCode[statWordMachine]
	if len(machine.Subjects) != 2 || machine.Value == nil || *machine.Value != 2 {
		t.Fatalf("wordMachine = %+v, want 2 co-winners / value 2 (raw Got count)", machine)
	}
	lightning := byCode[statLightningGuesser]
	if len(lightning.Subjects) != 1 || lightning.Subjects[0].PlayerID != players[0].Player.ID ||
		lightning.Value == nil || *lightning.Value != 800 {
		t.Fatalf("lightningGuesser = %+v, want player[0]/800ms avg", lightning)
	}
	butter := byCode[statButterfingers]
	if len(butter.Subjects) != 1 || butter.Subjects[0].PlayerID != players[2].Player.ID ||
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
	game.ensureTelemetry()
	if stats := game.buildGameStats(); stats != nil {
		t.Fatalf("buildGameStats = %+v, want nil for empty telemetry", stats)
	}
}

// TestStatsForSnapshotOnlyAtFinished guards the Finished-only secrecy boundary: mid-game snapshots
// carry no stats, and the wire recap rows never leak the InHandMs telemetry.
func TestStatsForSnapshotOnlyAtFinished(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _, _, _ := reachPlay(t, reg, "космодром") //nolint:dogsled // only the game id is needed here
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
			{EntryID: "e1", Text: "космодром", Outcome: turnOutcomeGot, InHandMs: 1234567, RemainingMs: 7654321},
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

// TestBuildGameStatsClutchToughCookieDrawing seeds telemetry directly and checks the four new
// awards: Clutch (min remaining, co-winners on a tie), Tough Cookie (max DrawCount), Picasso (max
// single-drawing point count), and Masterpiece (word with the most drawing points).
//
//nolint:cyclop // one scenario asserts all four new callouts (subjects, co-winners, values) at once
func TestBuildGameStatsClutchToughCookieDrawing(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "космодром", "бутерброд", "парасолька")
	game := reg.Get(gameID)
	game.ensureTelemetry()

	// player[0] & player[1] tie on the min remaining (500ms) => Clutch co-winners. player[2] is the
	// lone Picasso (342 points); player[0] drew fewer (218).
	game.DescriberStats[players[0].Player.ID] = &describerTelemetry{
		GotCount: 3, MinGotRemainingMs: 500, BestDrawingPoints: 218,
	}
	game.DescriberStats[players[1].Player.ID] = &describerTelemetry{GotCount: 2, MinGotRemainingMs: 500}
	game.DescriberStats[players[2].Player.ID] = &describerTelemetry{
		GotCount: 1, MinGotRemainingMs: 4000, BestDrawingPoints: 342,
	}

	// бутерброд drawn most (Tough Cookie, 5); космодром has the most detailed drawing (Masterpiece, 342).
	game.EntryStats["космодром"] = &entryTelemetry{
		GuessCount: 1, SumGuessMs: 500, FastestMs: 500, SlowestMs: 500, DrawCount: 3, DrawingPoints: 342,
	}
	game.EntryStats["бутерброд"] = &entryTelemetry{
		GuessCount: 2, SumGuessMs: 40000, FastestMs: 18000, SlowestMs: 22000, DrawCount: 5, DrawingPoints: 87,
	}
	game.EntryStats["парасолька"] = &entryTelemetry{
		GuessCount: 1, SumGuessMs: 3000, FastestMs: 3000, SlowestMs: 3000, DrawCount: 4, DrawingPoints: 218,
	}

	stats := game.buildGameStats()
	if stats == nil {
		t.Fatal("buildGameStats = nil, want callouts")
	}
	byCode := map[string]statCalloutWire{}
	for _, callout := range stats.Callouts {
		byCode[callout.Code] = callout
	}

	clutch := byCode[statClutch]
	if len(clutch.Subjects) != 2 || clutch.Value == nil || *clutch.Value != 500 {
		t.Fatalf("clutch = %+v, want 2 co-winners / value 500ms", clutch)
	}
	tough := byCode[statToughCookie]
	if len(tough.Subjects) != 1 || tough.Subjects[0].Text != "бутерброд" || tough.Value == nil || *tough.Value != 5 {
		t.Fatalf("toughCookie = %+v, want бутерброд/5", tough)
	}
	picasso := byCode[statPicasso]
	if len(picasso.Subjects) != 1 || picasso.Subjects[0].PlayerID != players[2].Player.ID ||
		picasso.Value == nil || *picasso.Value != 342 {
		t.Fatalf("picasso = %+v, want player[2]/342", picasso)
	}
	masterpiece := byCode[statMasterpiece]
	if len(masterpiece.Subjects) != 1 || masterpiece.Subjects[0].Text != "космодром" ||
		masterpiece.Value == nil || *masterpiece.Value != 342 {
		t.Fatalf("masterpiece = %+v, want космодром/342", masterpiece)
	}
}

// TestDrawingPointCaptureSemantics checks captureDrawingPoints keeps the FINAL-snapshot max, and is
// a no-op outside Drawing mode or with an empty canvas.
func TestDrawingPointCaptureSemantics(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "космодром", "бутерброд")
	game := reg.Get(gameID)
	game.ensureTelemetry()
	describer := players[0].Player.ID
	game.DescriberID = describer
	game.Round = drawingRound
	game.Round2Mode = Round2ModeDrawing

	game.CurrentEntry = &hatEntry{Text: "космодром"}
	game.Strokes = strokesWithPointCounts(3, 3, 2, 2) // 10 points
	game.captureDrawingPoints()
	game.Strokes = strokesWithPointCounts(2, 2) // fewer points (erase + redraw) must not lower the max
	game.captureDrawingPoints()
	game.Strokes = strokesWithPointCounts(20, 5) // a more detailed final drawing raises it
	game.captureDrawingPoints()
	if got := game.EntryStats["космодром"].DrawingPoints; got != 25 {
		t.Fatalf("космодром DrawingPoints = %d, want 25 (max snapshot)", got)
	}
	if got := game.DescriberStats[describer].BestDrawingPoints; got != 25 {
		t.Fatalf("describer BestDrawingPoints = %d, want 25", got)
	}

	// Charades never accumulates.
	game.Round2Mode = Round2ModeCharades
	game.CurrentEntry = &hatEntry{Text: "бутерброд"}
	game.Strokes = strokesWithPointCounts(9)
	game.captureDrawingPoints()
	if stat := game.EntryStats["бутерброд"]; stat != nil && stat.DrawingPoints != 0 {
		t.Fatalf("бутерброд DrawingPoints = %d in Charades, want 0", stat.DrawingPoints)
	}

	// Empty canvas is a no-op.
	game.Round2Mode = Round2ModeDrawing
	game.CurrentEntry = &hatEntry{Text: "космодром"}
	game.Strokes = nil
	game.captureDrawingPoints()
	if got := game.EntryStats["космодром"].DrawingPoints; got != 25 {
		t.Fatalf("космодром DrawingPoints = %d after empty capture, want 25 unchanged", got)
	}
}

// TestDrawingPointsCapturedAtWordBoundary proves the capture is wired into drawEntry: the outgoing
// Entry's final point count is recorded just before the buffer is cleared for the next word.
func TestDrawingPointsCapturedAtWordBoundary(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 7, 6, 12, 0, 0, 0, time.UTC)
	reg, _ := telemetryClock(base)
	gameID, players, _, _ := reachPlay(t, reg, "космодром", "бутерброд")
	game := reg.Get(gameID)
	game.ensureTelemetry()
	game.DescriberID = players[0].Player.ID
	game.Round = drawingRound
	game.Round2Mode = Round2ModeDrawing
	game.CurrentEntry = &hatEntry{Text: "космодром"}
	game.Strokes = strokesWithPointCounts(3, 3, 3, 3, 3) // 15 points for the in-hand word
	game.Hat = []hatEntry{{Text: "бутерброд"}}

	game.drawEntry(reg.now()) // moves to the next word — must snapshot before clearing

	if got := game.EntryStats["космодром"].DrawingPoints; got != 15 {
		t.Fatalf("космодром DrawingPoints = %d after boundary, want 15", got)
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
	gameID, _, _, _ := reachPlay(t, reg, "космодром", "бутерброд") //nolint:dogsled // only the game id is needed here
	game := reg.Get(gameID)
	describer := game.DescriberID

	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	deadline := reg.Get(gameID).Deadline
	// First got is the looser one (earlier => more remaining); it survives.
	*clock = base.Add(500 * time.Millisecond)
	if _, err := reg.GotIt(gameID, describer, ""); err != nil {
		t.Fatalf("GotIt first: %v", err)
	}
	// Second got is the tighter one (later => less remaining) — reverted below so it must not win.
	*clock = base.Add(3000 * time.Millisecond)
	tightID := reg.Get(gameID).CurrentEntry.ID
	if _, err := reg.GotIt(gameID, describer, ""); err != nil { // empties Hat => recap
		t.Fatalf("GotIt second: %v", err)
	}
	rev := turnLogRevisionCmd{EntryID: tightID, Outcome: turnOutcomeNeutral}
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []turnLogRevisionCmd{rev}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmRecapOK(t, reg, gameID, describer)

	// The tighter got (base+3000ms) was reverted; only the looser got (base+500ms) is confirmed, so
	// Clutch reads its remaining — not the reverted, tighter one.
	wantMin := deadline.Sub(base.Add(500 * time.Millisecond)).Milliseconds()
	if got := reg.Get(gameID).DescriberStats[describer].MinGotRemainingMs; got != wantMin {
		t.Fatalf("MinGotRemainingMs = %d, want %d (reverted tighter got excluded)", got, wantMin)
	}
}
