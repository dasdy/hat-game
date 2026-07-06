package main

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// telemetryClock builds a Registry with an identity Hat shuffle (so Entries draw in submission
// order) and a mutable clock, so a test can advance time between a draw and its outcome and thus
// observe non-zero in-hand intervals. Returns the registry and a pointer to the clock to advance.
func telemetryClock(base time.Time) (*Registry, *time.Time) {
	clock := base
	reg := withShuffle(func(_ int, _ func(i, j int)) {}) // identity: keep sealed order
	reg.now = func() time.Time { return clock }
	return reg, &clock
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
// to Got it in recap; the confirmed fold must credit the guess and not "kept losing".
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
	if d := game.DescriberStats[describer]; d == nil || d.GotCount != 1 || d.KeptLosingCount != 0 {
		t.Fatalf("describer telemetry = %+v, want GotCount 1 / KeptLosing 0", d)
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
}

// TestBuildGameStatsCoWinnersAndExtremes seeds telemetry directly and checks buildGameStats picks
// co-winner Describers on a tie and the right Entry extremes.
//
//nolint:cyclop // one scenario asserts all five callouts plus co-winner ties in a single build
func TestBuildGameStatsCoWinnersAndExtremes(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, players, _, _ := reachPlay(t, reg, "космодром", "бутерброд", "парасолька")
	game := reg.Get(gameID)
	game.ensureTelemetry()

	// Two Describers tie on Got/Turn ratio (2/1 each) => co-winners.
	game.DescriberStats[players[0].Player.ID] = &describerTelemetry{GotCount: 2, TurnsDescribed: 1}
	game.DescriberStats[players[1].Player.ID] = &describerTelemetry{GotCount: 2, TurnsDescribed: 1, KeptLosingCount: 3}
	game.DescriberStats[players[2].Player.ID] = &describerTelemetry{GotCount: 1, TurnsDescribed: 1, KeptLosingCount: 1}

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

	kept := byCode[statKeptLosing]
	if len(kept.Subjects) != 1 || kept.Subjects[0].PlayerID != players[1].Player.ID {
		t.Fatalf("keptLosing subject = %v, want player[1]", kept.Subjects)
	}

	fastest := byCode[statFastestGuess]
	if len(fastest.Subjects) != 1 || fastest.Subjects[0].Text != "космодром" || *fastest.Value != 500 {
		t.Fatalf("fastestGuess = %+v, want космодром/500", fastest)
	}
	slowest := byCode[statSlowestGuess]
	if slowest.Subjects[0].Text != "бутерброд" || *slowest.Value != 22000 {
		t.Fatalf("slowestGuess = %+v, want бутерброд/22000", slowest)
	}
	hardest := byCode[statHardestWord]
	if hardest.Subjects[0].Text != "бутерброд" || *hardest.Value != 20000 {
		t.Fatalf("hardestWord = %+v, want бутерброд/20000 (avg)", hardest)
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
			{EntryID: "e1", Text: "космодром", Outcome: turnOutcomeGot, InHandMs: 1234567},
		},
	}
	blob, err := json.Marshal(game.turnLogWire())
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if strings.Contains(string(blob), "1234567") || strings.Contains(strings.ToLower(string(blob)), "inhand") {
		t.Fatalf("turnLogWire leaked InHandMs telemetry: %s", blob)
	}
}
