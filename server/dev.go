package main

// Developer-mode fast-forward commands (issue 78, ADR 0017). These compose the same domain
// primitives the real clock uses so a dev shortcut is indistinguishable from the genuine
// transition — no bespoke paths, no divergence from the timeout/round-boundary rules. They are
// reachable only when the server runs with HAT_DEV_MODE set (gated in handleCommand), so a normal
// deployment never honors them even if a client sends the command. None reveals real Entry text
// (ADR 0002/0012): Skip Timer/Jump reuse existing recap/round paths, Fill generates fake words.

// DevSkipTurn forces the in-progress Turn to end exactly as if its clock ran out: the in-hand
// Entry becomes an editable missed recap row and the Turn enters recap (issue 68, ADR 0010). It is
// the single-game analogue of ExpireTurns with the same reason and boundary, so clients see an
// identical timeout recap.
func (r *Registry) DevSkipTurn(gameID string) (recapTransition, error) {
	return mutateLocked(r, gameID, func(game *Game) (recapTransition, error) {
		if game.Stage != StagePlay || !game.inTurnProgress() {
			return recapTransition{}, commandError{Code: "TURN_NOT_ACTIVE"}
		}
		now := r.now()
		if game.CurrentEntry != nil {
			game.appendTurnLogMissed(*game.CurrentEntry, game.inHandMs(now))
		}
		describerID := game.DescriberID
		r.closeTurnIntoRecap(game, now, recapReasonTimeout, gotItContinue)
		return recapTransition{
			GameID:      game.ID,
			DescriberID: describerID,
			Scope:       scopeFromGame(game),
			Payload:     buildTurnRecapPayload(game, true),
		}, nil
	})
}

// DevJumpToRound discards the current Round's in-progress state and advances to the start of the
// next Round: cumulative Scores carry forward, the Hat is refilled from a pristine sealed pool, and
// rotation pointers carry forward exactly like a real Round boundary (startNextRound). In-hand,
// Penalty-hold, and recap state are cleared first so the next Round starts clean. It is a no-op
// error on the final Round (use DevJumpToFinished to end the Game).
func (r *Registry) DevJumpToRound(gameID string) (roundTransition, error) {
	return mutateLocked(r, gameID, func(game *Game) (roundTransition, error) {
		if game.Stage != StagePlay {
			return roundTransition{}, commandError{Code: "WRONG_STAGE"}
		}
		if game.Round >= totalRounds {
			return roundTransition{}, commandError{Code: "DEV_AT_FINAL_ROUND"}
		}
		// Discard current-Round progress before advancing: drop held Entries and clear recap.
		// Penalized Entries carry no cross-Turn draw restriction (ADR 0018), so the sealed pool is
		// already pristine.
		game.PenaltyHold = nil
		r.clearRecap(game)
		// startNextRound carries the rotation forward, ticks the Round, seeds its subtotal, and
		// refills the Hat from the sealed pool — the same path a real boundary uses.
		r.startNextRound(game)
		r.recordProgressLocked(game)
		return roundTransition{
			GameID:  game.ID,
			Payload: roundStartedPayload(game),
		}, nil
	})
}

// devFinishResult carries the final tally for the dev Jump-to-Finished broadcast.
type devFinishResult struct {
	Scores     map[string]int
	Scoreboard *scoreboardWire
	Stats      *gameStatsWire
}

// DevJumpToFinished ends the Game immediately with the current Scores, for testing the end screen.
// Only meaningful during Play (that is where cumulative Scores exist); it reuses game.finish and
// scoreboardWire so the Finished state matches a real Game-over. Stats reflect whatever real
// telemetry accrued (usually none on a jump) — DevDemoFinished seeds representative fake stats.
func (r *Registry) DevJumpToFinished(gameID string) (devFinishResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (devFinishResult, error) {
		if game.Stage != StagePlay {
			return devFinishResult{}, commandError{Code: "WRONG_STAGE"}
		}
		from := game.Stage
		game.finish(r.now())
		logStageChange(gameID, from, StageFinished)
		r.recordProgressLocked(game)
		return devFinishResult{
			Scores:     game.scoresWire(),
			Scoreboard: game.scoreboardWire(),
			Stats:      game.buildGameStats(),
		}, nil
	})
}

// DevDemoFinished ends the Game with representative FAKE fun-stats seeded, so the Finished-screen
// stats/awards surface (issues 79, 80) can be previewed without playing a full Game. The fake
// words are clearly invented; the Describer awards are keyed on real roster Player IDs so their
// subjects resolve to real nicknames. Dev-gated (HAT_DEV_MODE) — never reachable by real players.
func (r *Registry) DevDemoFinished(gameID string) (devFinishResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (devFinishResult, error) {
		if game.Stage != StagePlay {
			return devFinishResult{}, commandError{Code: "WRONG_STAGE"}
		}
		game.seedDemoTelemetry()
		from := game.Stage
		game.finish(r.now())
		logStageChange(gameID, from, StageFinished)
		r.recordProgressLocked(game)
		return devFinishResult{
			Scores:     game.scoresWire(),
			Scoreboard: game.scoreboardWire(),
			Stats:      game.buildGameStats(),
		}, nil
	})
}

// seedDemoTelemetry fills the telemetry maps and Scores with representative fake data for the dev
// stats preview (DevDemoFinished). Fake entry words are obviously invented; awards key on real
// roster Player IDs when available.
//
//nolint:mnd // hand-picked fixture values for the dev-only stats preview, not domain constants
func (g *Game) seedDemoTelemetry() {
	// DrawCount spread drives Tough Cookie (бутерброд, 5); DrawingPoints drives Masterpiece
	// (космодром, 342) — the online-only drawing awards (issue 85).
	g.EntryStats = map[string]*entryTelemetry{
		"космодром":  {SumGuessMs: 2400, GuessCount: 3, DrawCount: 3, FastestMs: 700, SlowestMs: 1100, DrawingPoints: 342},
		"бутерброд":  {SumGuessMs: 34000, GuessCount: 2, DrawCount: 5, FastestMs: 12000, SlowestMs: 22000, DrawingPoints: 87},
		"парасолька": {SumGuessMs: 9000, GuessCount: 3, DrawCount: 4, FastestMs: 2000, SlowestMs: 4500, DrawingPoints: 218},
	}
	g.DescriberStats = map[string]*describerTelemetry{}
	for idx, player := range g.Players {
		switch idx {
		case 0:
			// Best describer (9 got) and sharpest guesser, but not the quickest.
			g.DescriberStats[player.ID] = &describerTelemetry{
				GotCount: 9, TurnsDescribed: 3, SumGotMs: 45000,
				GuessedCount: 6, BestDrawingPoints: 218,
			}
		case 1:
			// Most Turns described → hardest worker; clutchest buzzer-beater (700ms left).
			g.DescriberStats[player.ID] = &describerTelemetry{
				GotCount: 3, TurnsDescribed: 4, SumGotMs: 21000,
				GuessedCount: 2, MinGotRemainingMs: 700,
			}
		default:
			// Lowest avg in-hand time (8000ms/got) → quickest describer; Picasso (342 points).
			g.DescriberStats[player.ID] = &describerTelemetry{
				GotCount: 5, TurnsDescribed: 3, SumGotMs: 40000, GuessedCount: 4,
				BestDrawingPoints: 342, MinGotRemainingMs: 3000,
			}
		}
		if idx >= 2 {
			break
		}
	}
	// Give the scoreboard some spread so the winner reads clearly.
	for idx, unitID := range g.TeamOrder {
		g.Scores[unitID] = max(12-idx*3, 1)
	}
}

// devFilledEntry is one generated Entry produced by DevFillEntries, shaped like a normal
// entrySubmitted event so the hub can fan it out through the standard submission path.
type devFilledEntry struct {
	PlayerID string
	EntryID  string
	Text     string
	Count    int
	Done     bool
}

// DevFillEntries tops up every roster Player's Submissions to EntriesPerPlayer with generated
// themed words, filling only the missing Entries (any real Entries a Player already typed are
// left untouched). Generated Entries use the same draft shape as SubmitEntry, so seal-on-Start is
// unchanged and partial seal still works. Submission stage only.
func (r *Registry) DevFillEntries(gameID string) ([]devFilledEntry, error) {
	return mutateLocked(r, gameID, func(game *Game) ([]devFilledEntry, error) {
		filled := make([]devFilledEntry, 0)
		for _, player := range game.Players {
			for len(game.Submissions[player.ID]) < game.EntriesPerPlayer {
				entry := entryDraft{ID: newEntryID(), Text: randomDevWord()}
				game.Submissions[player.ID] = append(game.Submissions[player.ID], entry)
				count := len(game.Submissions[player.ID])
				filled = append(filled, devFilledEntry{
					PlayerID: player.ID,
					EntryID:  entry.ID,
					Text:     entry.Text,
					Count:    count,
					Done:     count >= game.EntriesPerPlayer,
				})
			}
		}
		return filled, nil
	}, guardSubmission)
}
