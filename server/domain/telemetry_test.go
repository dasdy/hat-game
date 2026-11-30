package domain

import "testing"

const (
	testWordKosmodrom = "космодром"
	testWordButerbrod = "бутерброд"
	testWordParasolka = "парасолька"
)

// threePlayerGame is the fixture the accumulator tests fold against: three seats and a sealed
// pool of three Entries. These tests reach the telemetry through its own hooks, so they need no
// Registry and no Play -- the folded log IS the input (issue 87).
func threePlayerGame() *Game {
	return &Game{
		Players: []*Player{
			{ID: "p0", Nickname: "Ada"},
			{ID: "p1", Nickname: "Grace"},
			{ID: "p2", Nickname: "Katherine"},
		},
		SealedEntries: []HatEntry{
			{ID: "e0", Text: testWordKosmodrom},
			{ID: "e1", Text: testWordButerbrod},
			{ID: "e2", Text: testWordParasolka},
		},
	}
}

func freshTelemetry() *gameTelemetry {
	tel := &gameTelemetry{}
	tel.reset()
	return tel
}

func calloutsByCode(stats *GameStats) map[string]StatCallout {
	byCode := map[string]StatCallout{}
	if stats == nil {
		return byCode
	}
	for _, callout := range stats.Callouts {
		byCode[callout.Code] = callout
	}
	return byCode
}

// TestBuildGameStatsCoWinnersAndExtremes folds synthetic Turn logs and checks buildGameStats picks
// co-winner Describers on a tie, the per-Player awards, and the right Entry extremes.
//
//nolint:cyclop,funlen // one scenario asserts every award the fold produces
func TestBuildGameStatsCoWinnersAndExtremes(t *testing.T) {
	t.Parallel()
	game := threePlayerGame()
	tel := freshTelemetry()

	tel.foldTurn("p0", []TurnLogEntry{
		{Text: testWordKosmodrom, Outcome: TurnOutcomeGot, InHandMs: 500},
		{Text: testWordParasolka, Outcome: TurnOutcomeGot, InHandMs: 1500},
	})
	tel.foldTurn("p1", []TurnLogEntry{
		{Text: testWordButerbrod, Outcome: TurnOutcomeGot, InHandMs: 18000},
		{Text: testWordButerbrod, Outcome: TurnOutcomeGot, InHandMs: 22000},
	})
	tel.foldTurn("p2", []TurnLogEntry{
		{Text: testWordParasolka, Outcome: TurnOutcomeGot, InHandMs: 3000},
	})
	tel.foldTurn("p2", []TurnLogEntry{
		{Text: testWordKosmodrom, Outcome: TurnOutcomeMissed, InHandMs: 0},
	})
	tel.foldTurn("p2", []TurnLogEntry{
		{Text: testWordButerbrod, Outcome: TurnOutcomeMissed, InHandMs: 0},
	})

	stats := tel.buildGameStats(game.Players, game.SealedEntries)
	if stats == nil {
		t.Fatal("buildGameStats = nil, want callouts")
	}
	byCode := calloutsByCode(stats)

	best := byCode[StatBestDescriber]
	if len(best.Subjects) != 2 {
		t.Fatalf("bestDescriber subjects = %v, want 2 co-winners", best.Subjects)
	}
	if best.Value == nil || *best.Value != 2 {
		t.Fatalf("bestDescriber value = %v, want 2 (raw Got count)", best.Value)
	}

	quickest := byCode[StatQuickestDescriber]
	if len(quickest.Subjects) != 1 || quickest.Subjects[0].PlayerID != "p0" ||
		quickest.Value == nil || *quickest.Value != 1000 {
		t.Fatalf("quickestDescriber = %+v, want p0/1000ms avg", quickest)
	}

	sharpest := byCode[StatSharpestGuesser]
	if sharpest.Code != "" {
		t.Fatalf("sharpestGuesser = %+v, want omitted in Teams (no Guesser attribution)", sharpest)
	}

	worker := byCode[StatHardestWorker]
	if len(worker.Subjects) != 1 || worker.Subjects[0].PlayerID != "p2" ||
		worker.Value == nil || *worker.Value != 3 {
		t.Fatalf("hardestWorker = %+v, want p2/3", worker)
	}

	fastest := byCode[StatFastestGuess]
	if len(fastest.Subjects) != 1 || fastest.Subjects[0].Text != testWordKosmodrom || *fastest.Value != 500 {
		t.Fatalf("fastestGuess = %+v, want космодром/500", fastest)
	}
	slowest := byCode[StatSlowestGuess]
	if slowest.Subjects[0].Text != testWordButerbrod || *slowest.Value != 22000 {
		t.Fatalf("slowestGuess = %+v, want %s/22000", slowest, testWordButerbrod)
	}
	hardest := byCode[StatHardestWord]
	if hardest.Subjects[0].Text != testWordButerbrod || *hardest.Value != 20000 {
		t.Fatalf("hardestWord = %+v, want %s/20000 (avg)", hardest, testWordButerbrod)
	}
}

// TestBuildGameStatsNewPlayerAwards seeds telemetry via foldTurn and checks Word Machine
// co-winners and Butterfingers (Hard-mode penalty rows).
func TestBuildGameStatsNewPlayerAwards(t *testing.T) {
	t.Parallel()
	game := threePlayerGame()
	tel := freshTelemetry()

	tel.foldTurn("p0", []TurnLogEntry{
		{Text: testWordKosmodrom, Outcome: TurnOutcomeGot, InHandMs: 800},
		{Text: testWordButerbrod, Outcome: TurnOutcomeGot, InHandMs: 200},
	})
	tel.foldTurn("p1", []TurnLogEntry{
		{Text: testWordParasolka, Outcome: TurnOutcomeGot, InHandMs: 3000},
		{Text: testWordKosmodrom, Outcome: TurnOutcomeGot, InHandMs: 3000},
	})
	penalty := TurnLogEntry{Text: testWordParasolka, Outcome: TurnOutcomePenalty}
	tel.foldTurn("p2", []TurnLogEntry{
		{Text: testWordButerbrod, Outcome: TurnOutcomeGot, InHandMs: 5000},
		penalty, penalty, penalty, penalty,
	})

	stats := tel.buildGameStats(game.Players, game.SealedEntries)
	if stats == nil {
		t.Fatal("buildGameStats = nil, want callouts")
	}
	byCode := calloutsByCode(stats)

	machine := byCode[StatWordMachine]
	if len(machine.Subjects) != 2 || machine.Value == nil || *machine.Value != 2 {
		t.Fatalf("wordMachine = %+v, want 2 co-winners / value 2 (raw Got count)", machine)
	}
	butter := byCode[StatButterfingers]
	if len(butter.Subjects) != 1 || butter.Subjects[0].PlayerID != "p2" ||
		butter.Value == nil || *butter.Value != 4 {
		t.Fatalf("butterfingers = %+v, want p2/4", butter)
	}
}

// TestBuildGameStatsClutchToughCookieDrawing asserts the issue 84/85 Clutch, Tough Cookie,
// Picasso, and Masterpiece callouts.
//
//nolint:cyclop // one scenario asserts all four new callouts (subjects, co-winners, values) at once
func TestBuildGameStatsClutchToughCookieDrawing(t *testing.T) {
	t.Parallel()
	game := threePlayerGame()
	tel := freshTelemetry()

	tel.foldTurn("p0", []TurnLogEntry{
		{Text: testWordKosmodrom, Outcome: TurnOutcomeGot, InHandMs: 500, RemainingMs: 500},
		{Text: testWordButerbrod, Outcome: TurnOutcomeGot, InHandMs: 1000, RemainingMs: 1000},
		{Text: testWordParasolka, Outcome: TurnOutcomeGot, InHandMs: 2000, RemainingMs: 3000},
	})
	tel.foldTurn("p1", []TurnLogEntry{
		{Text: testWordKosmodrom, Outcome: TurnOutcomeGot, InHandMs: 600, RemainingMs: 500},
		{Text: testWordButerbrod, Outcome: TurnOutcomeGot, InHandMs: 700, RemainingMs: 4000},
	})
	tel.foldTurn("p2", []TurnLogEntry{
		{Text: testWordParasolka, Outcome: TurnOutcomeMissed, InHandMs: 0},
	})
	tel.captureDrawingPoints(DrawingRound, Round2ModeDrawing, testWordKosmodrom, "p0", 218)
	tel.captureDrawingPoints(DrawingRound, Round2ModeDrawing, testWordButerbrod, "p0", 87)
	tel.captureDrawingPoints(DrawingRound, Round2ModeDrawing, testWordParasolka, "p0", 218)
	tel.captureDrawingPoints(DrawingRound, Round2ModeDrawing, testWordKosmodrom, "p2", 342)

	// Extra draws for Tough Cookie (бутерброд needs DrawCount 5).
	tel.foldTurn("p0", []TurnLogEntry{
		{Text: testWordButerbrod, Outcome: TurnOutcomeMissed, InHandMs: 0},
		{Text: testWordButerbrod, Outcome: TurnOutcomeMissed, InHandMs: 0},
	})
	tel.foldTurn("p1", []TurnLogEntry{
		{Text: testWordButerbrod, Outcome: TurnOutcomeMissed, InHandMs: 0},
	})

	stats := tel.buildGameStats(game.Players, game.SealedEntries)
	if stats == nil {
		t.Fatal("buildGameStats = nil, want callouts")
	}
	byCode := calloutsByCode(stats)

	clutch := byCode[StatClutch]
	if len(clutch.Subjects) != 2 || clutch.Value == nil || *clutch.Value != 500 {
		t.Fatalf("clutch = %+v, want 2 co-winners / value 500ms", clutch)
	}
	tough := byCode[StatToughCookie]
	if len(tough.Subjects) != 1 || tough.Subjects[0].Text != testWordButerbrod || tough.Value == nil || *tough.Value != 5 {
		t.Fatalf("toughCookie = %+v, want %s/5", tough, testWordButerbrod)
	}
	picasso := byCode[StatPicasso]
	if len(picasso.Subjects) != 1 || picasso.Subjects[0].PlayerID != "p2" ||
		picasso.Value == nil || *picasso.Value != 342 {
		t.Fatalf("picasso = %+v, want p2/342", picasso)
	}
	masterpiece := byCode[StatMasterpiece]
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
	tel := freshTelemetry()
	describer := "p1"
	players := []*Player{{ID: describer, Nickname: "drawer"}}

	tel.captureDrawingPoints(DrawingRound, Round2ModeDrawing, testWordKosmodrom, describer, 10)
	tel.captureDrawingPoints(DrawingRound, Round2ModeDrawing, testWordKosmodrom, describer, 4)
	tel.captureDrawingPoints(DrawingRound, Round2ModeDrawing, testWordKosmodrom, describer, 25)

	stats := tel.buildGameStats(players, nil)
	masterpiece := calloutsByCode(stats)[StatMasterpiece]
	if len(masterpiece.Subjects) != 1 || masterpiece.Subjects[0].Text != testWordKosmodrom ||
		masterpiece.Value == nil || *masterpiece.Value != 25 {
		t.Fatalf("masterpiece = %+v, want космодром/25 (max snapshot)", masterpiece)
	}
	picasso := calloutsByCode(stats)[StatPicasso]
	if len(picasso.Subjects) != 1 || picasso.Subjects[0].PlayerID != describer ||
		picasso.Value == nil || *picasso.Value != 25 {
		t.Fatalf("picasso = %+v, want describer/25", picasso)
	}

	tel.captureDrawingPoints(DrawingRound, Round2ModeCharades, testWordButerbrod, describer, 9)
	if stats2 := tel.buildGameStats(players, []HatEntry{{Text: testWordButerbrod}}); stats2 != nil {
		if mp := calloutsByCode(stats2)[StatMasterpiece]; len(mp.Subjects) > 1 {
			t.Fatal("unexpected extra masterpiece subjects for Charades capture")
		}
	}

	tel.captureDrawingPoints(DrawingRound, Round2ModeDrawing, testWordKosmodrom, describer, 0)
	masterpiece2 := calloutsByCode(tel.buildGameStats(players, nil))[StatMasterpiece]
	if masterpiece2.Value == nil || *masterpiece2.Value != 25 {
		t.Fatalf("masterpiece after empty capture = %+v, want 25 unchanged", masterpiece2)
	}
}
