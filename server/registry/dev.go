package registry

import (
	"github.com/dasdy/hat-game/server/internal/logging"

	"github.com/dasdy/hat-game/server/domain"
)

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
func (r *Registry) DevSkipTurn(gameID, hostActorID string) (RecapTransition, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (RecapTransition, error) {
		if game.Stage != domain.StagePlay || !game.InTurnProgress() {
			return RecapTransition{}, domain.CommandError{Code: "TURN_NOT_ACTIVE"}
		}
		now := r.now()
		if game.CurrentEntry != nil {
			game.AppendTurnLogMissed(*game.CurrentEntry, game.InHandMs(now))
		}
		describerID := game.DescriberID
		r.closeTurnIntoRecapLocked(game, now, domain.RecapReasonTimeout, domain.GotItContinue)
		return RecapTransition{
			GameID:      game.ID,
			DescriberID: describerID,
			Scope:       scopeFromGame(game.Game),
			Payload:     buildTurnRecapPayload(game.Game),
			Seq:         game.nextEventSeq(),
		}, nil
	}, guardHost(hostActorID))
}

// DevJumpToRound discards the current Round's in-progress state and advances to the start of the
// next Round: cumulative Scores carry forward, the Hat is refilled from a pristine sealed pool, and
// rotation pointers carry forward exactly like a real Round boundary (startNextRoundLocked). In-hand,
// Penalty-hold, and recap state are cleared first so the next Round starts clean. It is a no-op
// error on the final Round (use DevJumpToFinished to end the Game).
func (r *Registry) DevJumpToRound(gameID, hostActorID string) (RoundTransition, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (RoundTransition, error) {
		if game.Stage != domain.StagePlay {
			return RoundTransition{}, domain.CommandError{Code: "WRONG_STAGE"}
		}
		if game.Round >= domain.TotalRounds {
			return RoundTransition{}, domain.CommandError{Code: "DEV_AT_FINAL_ROUND"}
		}
		// Discard current-Round progress before advancing: drop held Entries and clear recap.
		// Penalized Entries carry no cross-Turn draw restriction (ADR 0018), so the sealed pool is
		// already pristine.
		game.PenaltyHold = nil
		game.ClearRecap()
		// startNextRoundLocked carries the rotation forward, ticks the Round, seeds its subtotal, and
		// refills the Hat from the sealed pool — the same path a real boundary uses.
		r.startNextRoundLocked(game)
		r.recordProgressLocked(game)
		return RoundTransition{
			GameID:  game.ID,
			Payload: roundStartedPayload(game.Game),
			Seq:     game.nextEventSeq(),
		}, nil
	}, guardHost(hostActorID))
}

// DevFinishResult carries the final tally for the dev Jump-to-Finished broadcast.
type DevFinishResult struct {
	Scores     map[string]int
	Scoreboard *ScoreboardWire
	Stats      *GameStatsWire
	Seq        uint64
}

// DevJumpToFinished ends the Game immediately with the current Scores, for testing the end screen.
// Only meaningful during Play (that is where cumulative Scores exist); it reuses game.finish and
// ScoreboardWire so the Finished state matches a real Game-over. Stats reflect whatever real
// telemetry accrued (usually none on a jump) — DevDemoFinished seeds representative fake stats.
func (r *Registry) DevJumpToFinished(gameID, hostActorID string) (DevFinishResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (DevFinishResult, error) {
		if game.Stage != domain.StagePlay {
			return DevFinishResult{}, domain.CommandError{Code: "WRONG_STAGE"}
		}
		from := game.Stage
		game.Finish(r.now())
		logging.StageChange(gameID, from.String(), domain.StageFinished.String())
		r.recordProgressLocked(game)
		return DevFinishResult{
			Scores:     game.ScoresCopy(),
			Scoreboard: scoreboardWire(game.Game),
			Stats:      gameStatsWire(game.BuildStats()),
			Seq:        game.nextEventSeq(),
		}, nil
	}, guardHost(hostActorID))
}

// DevDemoFinished ends the Game with representative FAKE fun-stats seeded, so the Finished-screen
// stats/awards surface (issues 79, 80) can be previewed without playing a full Game. The fake
// words are clearly invented; the Describer awards are keyed on real roster Player IDs so their
// subjects resolve to real nicknames. Dev-gated (HAT_DEV_MODE) — never reachable by real players.
func (r *Registry) DevDemoFinished(gameID, hostActorID string) (DevFinishResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (DevFinishResult, error) {
		if game.Stage != domain.StagePlay {
			return DevFinishResult{}, domain.CommandError{Code: "WRONG_STAGE"}
		}
		game.SeedDemoTelemetry()
		from := game.Stage
		game.Finish(r.now())
		logging.StageChange(gameID, from.String(), domain.StageFinished.String())
		r.recordProgressLocked(game)
		return DevFinishResult{
			Scores:     game.ScoresCopy(),
			Scoreboard: scoreboardWire(game.Game),
			Stats:      gameStatsWire(game.BuildStats()),
			Seq:        game.nextEventSeq(),
		}, nil
	}, guardHost(hostActorID))
}

// devFilledEntry is one generated Entry produced by DevFillEntries, shaped like a normal
// entrySubmitted event so the hub can fan it out through the standard submission path.
type devFilledEntry struct {
	PlayerID string
	EntryID  string
	Text     string
	Count    int
	Done     bool
	Seq      uint64
}

// DevFillEntries tops up every roster Player's Submissions to EntriesPerPlayer with generated
// themed words, filling only the missing Entries (any real Entries a Player already typed are
// left untouched). Generated Entries use the same draft shape as SubmitEntry, so seal-on-Start is
// unchanged and partial seal still works. Submission stage only.
func (r *Registry) DevFillEntries(gameID, hostActorID string) ([]devFilledEntry, error) {
	return mutateLocked(r, gameID, func(game lockedGame) ([]devFilledEntry, error) {
		filled := make([]devFilledEntry, 0)
		for _, player := range game.Players {
			for len(game.Submissions[player.ID]) < game.EntriesPerPlayer {
				entry := domain.EntryDraft{ID: newEntryID(), Text: randomDevWord()}
				game.Submissions[player.ID] = append(game.Submissions[player.ID], entry)
				count := len(game.Submissions[player.ID])
				filled = append(filled, devFilledEntry{
					PlayerID: player.ID,
					EntryID:  entry.ID,
					Text:     entry.Text,
					Count:    count,
					Done:     count >= game.EntriesPerPlayer,
					Seq:      game.nextEventSeq(),
				})
			}
		}
		return filled, nil
	}, guardHost(hostActorID), guardSubmission)
}
