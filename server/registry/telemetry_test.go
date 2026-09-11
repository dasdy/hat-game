package registry

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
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
func strokesWithPointCounts(counts ...int) []domain.CanvasStroke {
	strokes := make([]domain.CanvasStroke, len(counts))
	for strokeIdx, pointCount := range counts {
		points := make([]domain.StrokePoint, pointCount)
		for pointIdx := range points {
			points[pointIdx] = domain.StrokePoint{X: float64(pointIdx) * 0.01, Y: 0.5}
		}
		strokes[strokeIdx] = domain.CanvasStroke{
			ID: fmt.Sprintf("s%d", strokeIdx), Color: "#000000", Width: 5, Points: points,
		}
	}
	return strokes
}

func calloutsByCode(stats *domain.GameStats) map[string]domain.StatCallout {
	byCode := map[string]domain.StatCallout{}
	if stats == nil {
		return byCode
	}
	for _, callout := range stats.Callouts {
		byCode[callout.Code] = callout
	}
	return byCode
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
	if res.Boundary != domain.GotItEnterRecap {
		t.Fatalf("Boundary = %v, want GotItEnterRecap (Hat emptied mid-Turn)", res.Boundary)
	}
	confirmRecapOK(t, reg, gameID, describer)

	byCode := calloutsByCode(reg.Get(gameID).BuildStats())
	machine := byCode[domain.StatWordMachine]
	if len(machine.Subjects) != 1 || machine.Subjects[0].PlayerID != describer ||
		machine.Value == nil || *machine.Value != 2 {
		t.Fatalf("wordMachine = %+v, want describer with 2 got", machine)
	}
	fastest := byCode[domain.StatFastestGuess]
	if len(fastest.Subjects) != 1 || fastest.Subjects[0].Text != testWordKosmodrom ||
		fastest.Value == nil || *fastest.Value != 700 {
		t.Fatalf("fastestGuess = %+v, want космодром/700ms", fastest)
	}
	slowest := byCode[domain.StatSlowestGuess]
	if len(slowest.Subjects) != 1 || slowest.Subjects[0].Text != testWordButerbrod ||
		slowest.Value == nil || *slowest.Value != 2300 {
		t.Fatalf("slowestGuess = %+v, want бутерброд/2300ms", slowest)
	}
	worker := byCode[domain.StatHardestWorker]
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
	rev := domain.TurnRevision{EntryID: firstID, Outcome: domain.TurnOutcomeNeutral}
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{rev}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmRecapOK(t, reg, gameID, describer)

	byCode := calloutsByCode(reg.Get(gameID).BuildStats())
	if _, ok := byCode[domain.StatWordMachine]; ok {
		t.Fatalf("wordMachine present after neutral correction, want no got credit")
	}
	if _, ok := byCode[domain.StatFastestGuess]; ok {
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
	rev := domain.TurnRevision{EntryID: entryID, Outcome: domain.TurnOutcomeGot}
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{rev}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmRecapOK(t, reg, gameID, describer)

	byCode := calloutsByCode(reg.Get(gameID).BuildStats())
	machine := byCode[domain.StatWordMachine]
	if len(machine.Subjects) != 1 || machine.Subjects[0].PlayerID != describer ||
		machine.Value == nil || *machine.Value != 1 {
		t.Fatalf("wordMachine = %+v, want describer/1 got after correction", machine)
	}
	fastest := byCode[domain.StatFastestGuess]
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

	byCode := calloutsByCode(reg.Get(gameID).BuildStats())
	if _, ok := byCode[domain.StatFastestGuess]; ok {
		t.Fatal("fastestGuess present for penalized Entry, want no guess credit")
	}
	butter := byCode[domain.StatButterfingers]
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
	rev := domain.TurnRevision{EntryID: penalizedID, Outcome: domain.TurnOutcomeGot}
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{rev}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmRecapOK(t, reg, gameID, describer)

	if _, ok := calloutsByCode(reg.Get(gameID).BuildStats())[domain.StatButterfingers]; ok {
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
	butter := calloutsByCode(reg.Get(gameID).BuildStats())[domain.StatButterfingers]
	if len(butter.Subjects) != 1 || butter.Subjects[0].PlayerID != describer ||
		butter.Value == nil || *butter.Value != 2 {
		t.Fatalf("butterfingers = %+v, want describer/2 (two Easy discards counted live)", butter)
	}
}

// TestBuildGameStatsEmptyWhenNoData returns nil so the payload field is omitted for a degenerate
// (no telemetry) Game.
func TestBuildGameStatsEmptyWhenNoData(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _, _, _ := reachPlay(t, reg, "solo") //nolint:dogsled // only the game id is needed here
	game := reg.Get(gameID)
	if stats := game.BuildStats(); stats != nil {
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
	if statsForSnapshot(game) != nil {
		t.Fatal("statsForSnapshot non-nil during Play, want nil before Finished")
	}
}

// TestTurnLogWireHidesInHandMs verifies the server-internal InHandMs never appears in the marshaled
// recap rows (ADR 0002).
func TestTurnLogWireHidesInHandMs(t *testing.T) {
	t.Parallel()
	game := &domain.Game{
		TurnLog: []domain.TurnLogEntry{
			{EntryID: "e1", Text: testWordKosmodrom, Outcome: domain.TurnOutcomeGot, InHandMs: 1234567, RemainingMs: 7654321},
		},
	}
	blob, err := json.Marshal(turnLogWire(game))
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

// TestDrawingPointsCapturedAtWordBoundary proves the capture is wired into DrawEntry: the outgoing
// Entry's final point count is recorded just before the buffer is cleared for the next word.
func TestDrawingPointsCapturedAtWordBoundary(t *testing.T) {
	t.Parallel()
	base := time.Date(2026, 7, 6, 12, 0, 0, 0, time.UTC)
	reg, _ := telemetryClock(base)
	gameID, players, _, _ := reachPlay(t, reg, testWordKosmodrom, "бутерброд")
	game := reg.Get(gameID)
	game.DescriberID = players[0].Player.ID
	game.Round = domain.DrawingRound
	game.Round2Mode = domain.Round2ModeDrawing
	game.CurrentEntry = &domain.HatEntry{Text: testWordKosmodrom}
	game.Strokes = strokesWithPointCounts(3, 3, 3, 3, 3) // 15 points for the in-hand word
	game.Hat = []domain.HatEntry{{Text: "бутерброд"}}

	game.DrawEntry(reg.now())

	masterpiece := calloutsByCode(game.BuildStats())[domain.StatMasterpiece]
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
	rev := domain.TurnRevision{EntryID: tightID, Outcome: domain.TurnOutcomeNeutral}
	if _, err := reg.ReviseTurnOutcome(gameID, describer, []domain.TurnRevision{rev}); err != nil {
		t.Fatalf("ReviseTurnOutcome: %v", err)
	}
	confirmRecapOK(t, reg, gameID, describer)

	wantMin := float64(deadline.Sub(base.Add(500 * time.Millisecond)).Milliseconds())
	clutch := calloutsByCode(reg.Get(gameID).BuildStats())[domain.StatClutch]
	if len(clutch.Subjects) != 1 || clutch.Subjects[0].PlayerID != describer ||
		clutch.Value == nil || *clutch.Value != wantMin {
		t.Fatalf("clutch = %+v, want describer/%v (reverted tighter got excluded)", clutch, wantMin)
	}
}
