package registry

import (
	"slices"
	"time"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/internal/logging"
)

// startPlayResult is everything a successful StartPlay produces: the new stage, the sealed Hat
// size, and the Round 1 Turn (awaiting its Describer's Start) plus zeroed Scores, so the
// stageChanged broadcast carries the opening Turn without a follow-up snapshot.
type startPlayResult struct {
	Stage   string
	HatSize int
	Round   int
	Scores  map[string]int
	Turn    TurnWire
	Seq     uint64
}

// StartPlay seals the Hat with whatever Entries exist (partial seal) and advances to Play,
// setting up Round 1's round-robin. In Teams, the rotation units are the Teams in roster order and
// the first Team's first member opens as Describer; in Free-for-all the units are the Players and
// each Player describes their own Turn (ADR 0008, issue 17). The opening Turn awaits Start.
func (r *Registry) StartPlay(gameID, hostActorID string) (startPlayResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (startPlayResult, error) {
		hat := make([]domain.HatEntry, 0)
		for _, player := range game.Players {
			for _, draft := range game.Submissions[player.ID] {
				hat = append(hat, domain.HatEntry{ID: newEntryID(), Text: draft.Text})
			}
		}
		game.SealedEntries = slices.Clone(hat)
		domain.ShuffleEntries(hat, r.shuffle)
		game.Hat = hat
		from := game.Stage
		game.Stage = domain.StagePlay
		logging.StageChange(gameID, from.String(), domain.StagePlay.String())
		game.Round = 1
		// Shuffle the rotation order once, frozen for the whole Game (issue 71, ADR 0015): the
		// unit order plus, in Teams, each Team's Describer order. Keys below are unit IDs, so
		// score/turn bookkeeping is order-independent; only the Turn sequence changes.
		game.TeamOrder = game.ShuffledRotationOrder(r.orderShuffle)
		game.MemberOrder = game.ShuffledMemberOrder(r.orderShuffle)
		game.Scores = make(map[string]int, len(game.TeamOrder))
		for _, unitID := range game.TeamOrder {
			game.Scores[unitID] = 0
		}
		game.RoundScores = []map[string]int{game.ZeroScores()}
		game.TeamTurns = make(map[string]int, len(game.TeamOrder))
		game.ActiveTeamIdx = 0
		game.IntermissionUntil = time.Time{}
		// Fresh fun-stats telemetry for the new Game (issues 79, 80).
		game.ResetTelemetry()
		game.DrawnAt = time.Time{}
		game.ReadyNextDescriber()
		r.recordProgressLocked(game)
		return startPlayResult{
			Stage:   game.Stage.String(),
			HatSize: len(game.Hat),
			Round:   game.Round,
			Scores:  game.ScoresCopy(),
			Turn:    turnWire(game.Game),
			Seq:     game.nextEventSeq(),
		}, nil
	}, guardHost(hostActorID), guardSubmission)
}

// startTurnResult carries the started Turn: the drawn Entry (for the Describer) and the Turn
// view (in-progress, with the deadline) for the broadcast.
type startTurnResult struct {
	Entry     EntryWire
	HatSize   int
	Turn      TurnWire
	CanvasGen uint64
	Seq       uint64
}

// StartTurn begins the Describer's Turn: it starts the server clock and draws the first Entry
// into the Describer's hand. The Entry stays hidden from everyone else (ADR 0002). It rejects a
// Turn already in progress and an empty Hat (nothing to describe).
func (r *Registry) StartTurn(gameID, playerID string, seatEpoch ...uint64) (startTurnResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (startTurnResult, error) {
		if game.Phase == domain.PhaseInProgress {
			return startTurnResult{}, domain.CommandError{Code: "TURN_ALREADY_ACTIVE"}
		}
		if len(game.Hat) == 0 {
			return startTurnResult{}, domain.CommandError{Code: "HAT_EMPTY"}
		}
		now := r.now()
		game.StartTurnProgress(now)
		game.DrawEntry(now)
		r.recordProgressLocked(game)
		var entry EntryWire
		if game.CurrentEntry != nil {
			entry = EntryWire{ID: game.CurrentEntry.ID, Text: game.CurrentEntry.Text}
		}
		return startTurnResult{
			Entry:     entry,
			HatSize:   len(game.Hat),
			Turn:      turnWire(game.Game),
			CanvasGen: game.CanvasGen,
			Seq:       game.nextEventSeq(),
		}, nil
	}, guardDescriberTurn(playerID), guardSeatEpoch(playerID, optionalEpoch(seatEpoch)))
}

// GotItResult carries the outcome of a scored Entry. Boundary says whether the Turn continues,
// the Round ended (intermission), or the Game finished; the remaining fields are populated to
// match. While the Turn continues only NextEntry/Turn/HatSize/Scores are meaningful.
type GotItResult struct {
	// Seq is the EventSeq for the primary fan-out event (entryGuessed/entryPenalized/turnRecap/…).
	Seq      uint64
	Boundary domain.GotItBoundary
	Scores   map[string]int
	HatSize  int
	// PenaltyHoldSize is the Penalty hold depth after a Penalty mutation (diagnostic logging).
	PenaltyHoldSize int
	Turn            TurnWire
	// GuessedText is the text of the Entry just guessed (issue 73), set only on a Got it. Public — a
	// guessed Entry is no longer secret (ADR 0002); clients append it to the Turn's guessed list.
	GuessedText string
	// Turn-continues only:
	NextEntry *EntryWire // the next in-hand Entry (Describer-private)
	// CanvasGen is the post-DrawEntry buffer generation while the Turn continues (stroke relay gate).
	CanvasGen uint64
	// Recap-entered (GotItEnterRecap):
	Reason          string
	TurnScore       int
	WordsReturning  int
	RecapDeadline   int64
	PendingBoundary domain.GotItBoundary
	Log             []TurnLogEntryWire // Describer-only; scoped at broadcast
	// Round-ended only (after recap confirm):
	Round                int              // the Round that just finished
	RoundScores          []map[string]int // per-Round subtotals through the finished Round
	IntermissionDeadline int64            // unix millis the next Round auto-advances at
	// Finished only:
	Scoreboard *ScoreboardWire
}

// resolveEntryOutcomeLocked classifies what happens after an Entry leaves the Describer's hand (Got it
// or Penalty): the Turn continues, the Round ends, or the Game finishes.
func (r *Registry) resolveEntryOutcomeLocked(game lockedGame, now time.Time) GotItResult {
	game.DrawEntry(now)
	if game.CurrentEntry != nil {
		return GotItResult{
			Boundary:        domain.GotItContinue,
			Scores:          game.ScoresCopy(),
			HatSize:         len(game.Hat),
			PenaltyHoldSize: len(game.PenaltyHold),
			TurnScore:       game.TurnScoreFromLog(),
			NextEntry:       &EntryWire{ID: game.CurrentEntry.ID, Text: game.CurrentEntry.Text},
			Turn:            turnWire(game.Game),
			CanvasGen:       game.CanvasGen,
		}
	}
	// Hat empty — no in-hand Entry and nothing left to draw (ADR 0010). Enter Turn recap
	// immediately instead of leaving the Turn clock running until timeout.
	//
	// The pending boundary predicts what confirm (confirmTurnCloseLocked) will do: a penalized Entry sits
	// in the Penalty hold (outside the Hat) until it merges back on Turn close (ADR 0018), so while
	// the hold is non-empty the Round is not over even with an empty Hat. The Round ends only when
	// both the Hat and the hold are empty. Matches the Local engine's pendingBoundary (issue 76).
	var pending domain.GotItBoundary
	reason := domain.RecapReasonHatEmpty
	switch {
	case len(game.PenaltyHold) > 0 || len(game.Hat) > 0:
		pending = domain.GotItContinue
	case game.Round >= domain.TotalRounds:
		pending = domain.GotItFinished
	default:
		pending = domain.GotItRoundEnded
	}
	recap := r.closeTurnIntoRecapLocked(game, now, reason, pending)
	return GotItResult{
		Boundary:        recap.Boundary,
		Reason:          recap.Reason,
		Scores:          recap.Scores,
		HatSize:         recap.HatSize,
		PenaltyHoldSize: len(game.PenaltyHold),
		Turn:            recap.Turn,
		TurnScore:       recap.TurnScore,
		WordsReturning:  recap.WordsReturning,
		RecapDeadline:   recap.RecapDeadline,
		PendingBoundary: pending,
		Log:             turnLogWire(game.Game),
	}
}

// GotIt scores the in-hand Entry and draws the next. There is no skip. Scoring depends on the Play
// format (see creditEntry): Teams credit the active Team; Free-for-all credits the Describer and the
// named Guesser. If the Hat empties, the Round is complete (CLAUDE.md round boundary): on Rounds 1–2
// the Game enters a scoreboard intermission before auto-advancing; on the final Round it finishes.
// Otherwise the next Entry goes to the Describer alone and the clock keeps running.
func (r *Registry) GotIt(gameID, playerID, guesserID string, seatEpoch ...uint64) (GotItResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (GotItResult, error) {
		if !game.InTurnProgress() || game.CurrentEntry == nil {
			return GotItResult{}, domain.CommandError{Code: "TURN_NOT_ACTIVE"}
		}
		now := r.now()
		// The TurnClock owns Turn end (ADR 0010). After Deadline, live scoring is rejected; the
		// Describer credits a last-second call-out via the missed recap row instead.
		if turnDeadlinePassed(game.Game, now) {
			return GotItResult{}, domain.CommandError{Code: "TURN_NOT_ACTIVE"}
		}
		if err := game.CreditEntry(playerID, guesserID); err != nil {
			return GotItResult{}, err
		}
		// Record the in-hand interval on the log row for fun-stats telemetry (issues 79, 80) before
		// resolveEntryOutcomeLocked draws the next Entry (which restamps DrawnAt). Remaining clock (Clutch,
		// issue 85) is captured live here while the Deadline is still set.
		game.AppendTurnLogGot(guesserID, game.InHandMs(now), max(game.Deadline.Sub(now).Milliseconds(), 0))
		// Capture the guessed Entry's text before resolveEntryOutcomeLocked draws the next one (issue 73).
		guessedText := game.CurrentEntry.Text
		r.recordProgressLocked(game)
		result := r.resolveEntryOutcomeLocked(game, now)
		result.GuessedText = guessedText
		result.Seq = game.nextEventSeq()
		return result, nil
	}, guardDescriberTurn(playerID), guardSeatEpoch(playerID, optionalEpoch(seatEpoch)))
}

// Penalty marks the in-hand Entry as a rule-break. Behavior depends on the Game's PenaltyMode
// (issue 69, ADR 0014). Hard (ADR 0009): −1 to the active scoring unit, the Entry moves to
// Penalty hold for the rest of the Turn, then the next Entry is drawn. Easy (default): a
// frictionless discard — no deduction, no Penalty hold, no draw restriction, no turn-log row;
// the Entry returns to the Hat immediately (reshuffled) and is redrawable this Turn, possibly the
// same Entry twice. Live discards surface only as the running discard tally (the client folds it
// from the entryPenalized event), never as a per-Entry recap row.
func (r *Registry) Penalty(gameID, playerID string, seatEpoch ...uint64) (GotItResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (GotItResult, error) {
		if !game.InTurnProgress() || game.CurrentEntry == nil {
			return GotItResult{}, domain.CommandError{Code: "TURN_NOT_ACTIVE"}
		}
		now := r.now()
		if turnDeadlinePassed(game.Game, now) {
			return GotItResult{}, domain.CommandError{Code: "TURN_NOT_ACTIVE"}
		}
		if game.PenaltyMode == domain.PenaltyModeEasy {
			returned := *game.CurrentEntry
			game.Hat = append(game.Hat, returned)
			domain.ShuffleEntries(game.Hat, r.shuffle)
			game.CurrentEntry = nil
			// Easy discards leave no recap row, so the Butterfingers fumble tally is credited to the
			// current Describer live here (Hard-mode Penalties fold from the log instead, telemetry.go).
			if game.DescriberID != "" {
				game.CreditDescriberDiscard()
			}
			r.recordProgressLocked(game)
			result := r.resolveEntryOutcomeLocked(game, now)
			result.Seq = game.nextEventSeq()
			return result, nil
		}
		// Hard mode: the Entry sits in the Penalty hold (outside the Hat) for the rest of the Turn,
		// then re-enters the Hat unrestricted on Turn close (ADR 0018) — no cross-Turn draw restriction.
		held := *game.CurrentEntry
		game.PenaltyHold = append(game.PenaltyHold, held)
		game.DebitPenalty()
		game.AppendTurnLogPenalty(game.InHandMs(now))
		r.recordProgressLocked(game)
		result := r.resolveEntryOutcomeLocked(game, now)
		result.Seq = game.nextEventSeq()
		return result, nil
	}, guardDescriberTurn(playerID), guardSeatEpoch(playerID, optionalEpoch(seatEpoch)))
}

func turnDeadlinePassed(game *domain.Game, now time.Time) bool {
	return !game.Deadline.IsZero() && now.After(game.Deadline)
}

// ExpireTurns ends every in-progress Turn whose deadline has lapsed: the in-hand Entry is logged
// as a missed recap row and the Turn enters recap. It mirrors SweepGrace — the server owns the
// clock, so a driver ticks this and the hub fans out turnRecap events. The missed Entry is not
// returned to the Hat here (issue 68): the Describer may reclassify it in recap (the Guessers may
// have called it out right as the clock hit zero), so confirm is the single authority that either
// credits it or returns it to the Hat (returnMissedEntriesToHat) — mirroring how neutral works.
func (r *Registry) ExpireTurns(now time.Time) []RecapTransition {
	r.mu.Lock()
	defer r.mu.Unlock()
	transitions := make([]RecapTransition, 0)
	for _, game := range r.games {
		if game.Stage != domain.StagePlay || !game.IntermissionUntil.IsZero() ||
			game.InRecap() || !game.InTurnProgress() || !now.After(game.Deadline) {
			continue
		}
		if game.CurrentEntry != nil {
			game.AppendTurnLogMissed(*game.CurrentEntry, game.InHandMs(now))
		}
		describerID := game.DescriberID
		r.closeTurnIntoRecapLocked(hold(game), now, domain.RecapReasonTimeout, domain.GotItContinue)
		transitions = append(transitions, RecapTransition{
			GameID:      game.ID,
			DescriberID: describerID,
			Scope:       scopeFromGame(game),
			Payload:     buildTurnRecapPayload(game),
			Seq:         hold(game).nextEventSeq(),
		})
	}
	return transitions
}

// RoundTransition is a Round the server clock auto-advanced when its intermission lapsed, ready
// for the hub to broadcast as a roundStarted event. Payload is the Entry-free event body (the
// opening Turn of the new Round is awaiting Start, so no Entry is in play).
type RoundTransition struct {
	GameID  string
	Payload RoundStartedWire
	Seq     uint64
}

func guardInIntermission(g lockedGame) error {
	if g.Stage != domain.StagePlay || g.IntermissionUntil.IsZero() {
		return domain.CommandError{Code: "NOT_IN_INTERMISSION"}
	}
	return nil
}

func roundStartedPayload(game *domain.Game) RoundStartedWire {
	return RoundStartedWire{
		Round:   game.Round,
		HatSize: len(game.Hat),
		Scores:  game.ScoresCopy(),
		Turn:    turnWire(game),
	}
}

// StartNextRound ends the scoreboard intermission immediately and begins the next Round. Any joined
// player may trigger it; the server clock auto-advance remains the backstop.
func (r *Registry) StartNextRound(gameID string) (RoundTransition, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (RoundTransition, error) {
		r.startNextRoundLocked(game)
		r.recordProgressLocked(game)
		return RoundTransition{
			GameID:  gameID,
			Payload: roundStartedPayload(game.Game),
			Seq:     game.nextEventSeq(),
		}, nil
	}, guardInIntermission)
}

// AdvanceIntermissions starts the next Round of every Game whose scoreboard intermission has
// lapsed: the Team/Describer pointers carry forward (the next Team comes up), the Hat refills with
// the sealed Entries, and the Round number ticks. It mirrors ExpireTurns — the server owns this
// clock too — returning one transition per Round that auto-advanced.
func (r *Registry) AdvanceIntermissions(now time.Time) []RoundTransition {
	r.mu.Lock()
	defer r.mu.Unlock()
	transitions := make([]RoundTransition, 0)
	for _, game := range r.games {
		if game.Stage != domain.StagePlay || game.IntermissionUntil.IsZero() || !now.After(game.IntermissionUntil) {
			continue
		}
		r.startNextRoundLocked(hold(game))
		r.recordProgressLocked(hold(game))
		transitions = append(transitions, RoundTransition{
			GameID:  game.ID,
			Payload: roundStartedPayload(game),
			Seq:     hold(game).nextEventSeq(),
		})
	}
	return transitions
}

// startNextRoundLocked carries the rotation forward into the next Round: it advances the
// Team/Describer pointers (so the next Team opens the Round and Turn counts even out across
// Rounds), refills the Hat from the sealed Entries in a fresh random order, ticks the Round, seeds
// its subtotal, and clears the intermission.
func (r *Registry) startNextRoundLocked(game lockedGame) {
	game.MergePenaltyHold(r.shuffle)
	game.EndTurn() // pointer carry: next Team up, its Describer armed awaiting Start
	game.Round++
	game.RoundScores = append(game.RoundScores, game.ZeroScores())
	game.RefillHatFromSealed(r.shuffle)
	game.IntermissionUntil = time.Time{}
}
