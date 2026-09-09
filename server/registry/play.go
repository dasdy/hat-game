package registry

import (
	"maps"
	"slices"
	"time"

	"github.com/dasdy/hat-game/server/internal/logging"
)

const (
	// TotalRounds is the number of Rounds in a Game (Alias → Charades/drawing → one-word Alias).
	TotalRounds = 3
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
}

// StartPlay seals the Hat with whatever Entries exist (partial seal) and advances to Play,
// setting up Round 1's round-robin. In Teams, the rotation units are the Teams in roster order and
// the first Team's first member opens as Describer; in Free-for-all the units are the Players and
// each Player describes their own Turn (ADR 0008, issue 17). The opening Turn awaits Start.
func (r *Registry) StartPlay(gameID string) (startPlayResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (startPlayResult, error) {
		hat := make([]HatEntry, 0)
		for _, player := range game.Players {
			for _, draft := range game.Submissions[player.ID] {
				hat = append(hat, HatEntry{ID: newEntryID(), Text: draft.Text})
			}
		}
		game.SealedEntries = slices.Clone(hat)
		shuffleEntries(hat, r.shuffle)
		game.Hat = hat
		from := game.Stage
		game.Stage = StagePlay
		logging.StageChange(gameID, from.String(), StagePlay.String())
		game.Round = 1
		// Shuffle the rotation order once, frozen for the whole Game (issue 71, ADR 0015): the
		// unit order plus, in Teams, each Team's Describer order. Keys below are unit IDs, so
		// score/turn bookkeeping is order-independent; only the Turn sequence changes.
		game.TeamOrder = game.shuffledRotationOrder(r.orderShuffle)
		game.MemberOrder = game.shuffledMemberOrder(r.orderShuffle)
		game.Scores = make(map[string]int, len(game.TeamOrder))
		for _, unitID := range game.TeamOrder {
			game.Scores[unitID] = 0
		}
		game.RoundScores = []map[string]int{game.zeroScores()}
		game.TeamTurns = make(map[string]int, len(game.TeamOrder))
		game.ActiveTeamIdx = 0
		game.IntermissionUntil = time.Time{}
		// Fresh fun-stats telemetry for the new Game (issues 79, 80).
		game.telemetry.reset()
		game.DrawnAt = time.Time{}
		game.readyNextDescriber()
		r.recordProgressLocked(game)
		return startPlayResult{
			Stage:   game.Stage.String(),
			HatSize: len(game.Hat),
			Round:   game.Round,
			Scores:  game.scoresWire(),
			Turn:    game.turnWire(),
		}, nil
	}, guardSubmission)
}

// rotationUnitIDs lists the Turn-rotation units for the current Play format: one ID per Team in
// roster order (Teams) or one per Player in join order (Free-for-all, where each unit ID is a
// Player ID, ADR 0008). The result drives ActiveTeamIdx and keys Scores and the per-Round subtotals.
func (g *Game) rotationUnitIDs() []string {
	if g.PlayFormat == PlayFormatFreeForAll {
		ids := make([]string, 0, len(g.Players))
		for _, player := range g.Players {
			ids = append(ids, player.ID)
		}
		return ids
	}
	ids := make([]string, 0, len(g.Teams))
	for _, team := range g.Teams {
		ids = append(ids, team.ID)
	}
	return ids
}

// shuffledRotationOrder is the round-robin order of rotation units, shuffled once at Play start
// and then frozen for the Game (issue 71, ADR 0015). The shuffle is injected so the core stays
// deterministic and tests can pin a known permutation.
func (g *Game) shuffledRotationOrder(shuffle func(n int, swap func(i, j int))) []string {
	order := g.rotationUnitIDs()
	shuffle(len(order), func(i, j int) { order[i], order[j] = order[j], order[i] })
	return order
}

// shuffledMemberOrder freezes each Team's Describer rotation order for the whole Game (issue 71,
// ADR 0015). It starts from teamMembers (roster order) and applies the injected shuffle per Team,
// so the role no longer always opens with the first-joined seat. Returns nil in Free-for-all,
// where the rotation unit is itself the Describer and there is no within-unit order.
func (g *Game) shuffledMemberOrder(shuffle func(n int, swap func(i, j int))) map[string][]string {
	if g.PlayFormat == PlayFormatFreeForAll {
		return nil
	}
	order := make(map[string][]string, len(g.Teams))
	for _, team := range g.Teams {
		members := g.teamMembers(team.ID)
		ids := make([]string, len(members))
		for i, member := range members {
			ids[i] = member.ID
		}
		shuffle(len(ids), func(i, j int) { ids[i], ids[j] = ids[j], ids[i] })
		order[team.ID] = ids
	}
	return order
}

// readyNextDescriber arms the active unit's next Turn and clears the clock and in-hand Entry so the
// Turn waits for Start. In Teams it picks the Describer for this Team's current Turn — the
// TeamTurns-th entry in the Team's frozen MemberOrder (shuffled once at StartPlay, issue 71), so
// the role rotates across Turns; a Team with no members yields a held Turn (DescriberID ""), which
// simply waits (CLAUDE.md) until the no-progress reaper backstops it. In Free-for-all the active
// unit is the Player, so that Player is the Describer (issue 17).
func (g *Game) readyNextDescriber() {
	g.armAwaitingStart()
	if g.PlayFormat == PlayFormatFreeForAll {
		g.DescriberID = g.activeTeamID()
		return
	}
	teamID := g.activeTeamID()
	order := g.MemberOrder[teamID]
	if len(order) == 0 {
		g.DescriberID = ""
		return
	}
	g.DescriberID = order[g.TeamTurns[teamID]%len(order)]
}

// endTurn closes the current Turn and advances the rotation: the Team's Turn count ticks (so its
// Describer rotates next time), the next Team in TeamOrder comes up, and its Turn is armed
// awaiting Start. It does not refill the Hat — the empty-Hat round boundary is issue 06.
// The caller must merge PenaltyHold first via mergePenaltyHold when the Turn was active.
func (g *Game) endTurn() {
	g.TeamTurns[g.activeTeamID()]++
	g.ActiveTeamIdx = (g.ActiveTeamIdx + 1) % len(g.TeamOrder)
	g.readyNextDescriber()
}

// TurnWire builds the JSON view of the current Turn without the Describer-private Entry; the
// Entry overlay is applied per-recipient by the caller (snapshot scoping or event build closure).
// Defined in play_recap.go (issue 38 adds recap phase).

// scoresWire returns a copy of the Score map so callers can fan it out after releasing the
// registry lock without racing a concurrent mutation.
func (g *Game) scoresWire() map[string]int {
	out := make(map[string]int, len(g.Scores))
	maps.Copy(out, g.Scores)
	return out
}

// zeroScores returns a fresh Team-ID→0 map sized to the roster, used to seed a Round's subtotal.
func (g *Game) zeroScores() map[string]int {
	out := make(map[string]int, len(g.TeamOrder))
	for _, teamID := range g.TeamOrder {
		out[teamID] = 0
	}
	return out
}

// roundScoresWire returns a deep copy of the per-Round subtotals so callers can fan it out after
// releasing the registry lock without racing a concurrent mutation.
func (g *Game) roundScoresWire() []map[string]int {
	out := make([]map[string]int, len(g.RoundScores))
	for i, round := range g.RoundScores {
		out[i] = maps.Clone(round)
	}
	return out
}

// startTurnResult carries the started Turn: the drawn Entry (for the Describer) and the Turn
// view (in-progress, with the deadline) for the broadcast.
type startTurnResult struct {
	Entry   EntryWire
	HatSize int
	Turn    TurnWire
}

// StartTurn begins the Describer's Turn: it starts the server clock and draws the first Entry
// into the Describer's hand. The Entry stays hidden from everyone else (ADR 0002). It rejects a
// Turn already in progress and an empty Hat (nothing to describe).
func (r *Registry) StartTurn(gameID, playerID string) (startTurnResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (startTurnResult, error) {
		if game.Phase == PhaseInProgress {
			return startTurnResult{}, commandError{Code: "TURN_ALREADY_ACTIVE"}
		}
		if len(game.Hat) == 0 {
			return startTurnResult{}, commandError{Code: "HAT_EMPTY"}
		}
		now := r.now()
		game.startTurnProgress(now)
		game.drawEntry(now)
		r.recordProgressLocked(game)
		var entry EntryWire
		if game.CurrentEntry != nil {
			entry = EntryWire{ID: game.CurrentEntry.ID, Text: game.CurrentEntry.Text}
		}
		return startTurnResult{
			Entry:   entry,
			HatSize: len(game.Hat),
			Turn:    game.turnWire(),
		}, nil
	}, guardDescriberTurn(playerID))
}

// gotItBoundary classifies what a scored Entry did to the game beyond continuing the Turn.
type gotItBoundary int

const (
	GotItContinue   gotItBoundary = iota // the Turn continues; the next Entry is in the Describer's hand
	GotItTurnEnded                       // the Hat is empty but Penalty hold remains; the Turn ends immediately
	GotItRoundEnded                      // the Hat emptied; a scoreboard intermission precedes the next Round
	GotItFinished                        // the Hat emptied on the final Round; the Game is over
	// GotItRoundCarry: the Hat emptied mid-Turn; the same unit carries its leftover time into the
	// next Round (issue 75, ADR 0016).
	GotItRoundCarry
)

// String names the boundary for logs and test diagnostics. Snake-case names, not the raw
// iota, so a boundary reads the same in a slog line as in a failure message.
func (b gotItBoundary) String() string {
	switch b {
	case GotItContinue:
		return "continue"
	case GotItTurnEnded:
		return "turn_ended"
	case GotItRoundEnded:
		return "round_ended"
	case GotItRoundCarry:
		return "round_carry"
	case GotItFinished:
		return "finished"
	case GotItEnterRecap:
		return "enter_recap"
	default:
		return "unknown"
	}
}

// GotItResult carries the outcome of a scored Entry. Boundary says whether the Turn continues,
// the Round ended (intermission), or the Game finished; the remaining fields are populated to
// match. While the Turn continues only NextEntry/Turn/HatSize/Scores are meaningful.
type GotItResult struct {
	Boundary gotItBoundary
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
	// Recap-entered (GotItEnterRecap):
	Reason          string
	TurnScore       int
	WordsReturning  int
	RecapDeadline   int64
	PendingBoundary gotItBoundary
	Log             []TurnLogEntryWire // Describer-only; scoped at broadcast
	// Round-ended only (after recap confirm):
	Round                int              // the Round that just finished
	RoundScores          []map[string]int // per-Round subtotals through the finished Round
	IntermissionDeadline int64            // unix millis the next Round auto-advances at
	// Finished only:
	Scoreboard *ScoreboardWire
}

// creditEntry awards the points for a guessed Entry to the cumulative Scores and the current
// Round's subtotal. Teams: +1 to the active Team (guesserID ignored). Free-for-all (ADR 0008,
// issue 17): +2 to the Describer and +1 to the credited Guesser, who must be another Player — the
// Describer bonus avoids perpetual ties in two-Player games. The caller must hold the registry lock.
//
// These point values are mirrored by the local engine's SCORING constants in
// web/src/local/engine/scoring.ts; the two engines must stay in sync (see issue 65).
func (g *Game) creditEntry(describerID, guesserID string) error {
	round := g.RoundScores[g.Round-1]
	if g.PlayFormat != PlayFormatFreeForAll {
		unit := g.activeTeamID()
		g.Scores[unit]++
		round[unit]++
		return nil
	}
	if guesserID == "" || guesserID == describerID || g.PlayerByID(guesserID) == nil {
		return commandError{Code: invalidCreditCode}
	}
	g.Scores[describerID] += 2
	g.Scores[guesserID]++
	round[describerID] += 2
	round[guesserID]++
	return nil
}

// debitPenalty applies −1 to the active scoring unit for a Penalty (ADR 0009, issue 37). Teams:
// the active Team; Free-for-all: the active Describer. The caller must hold the registry lock.
func (g *Game) debitPenalty() {
	unit := g.activeTeamID()
	g.Scores[unit]--
	g.RoundScores[g.Round-1][unit]--
}

// resolveEntryOutcome classifies what happens after an Entry leaves the Describer's hand (Got it
// or Penalty): the Turn continues, the Round ends, or the Game finishes.
func (r *Registry) resolveEntryOutcome(game *Game, now time.Time) (GotItResult, error) {
	game.drawEntry(now)
	if game.CurrentEntry != nil {
		return GotItResult{
			Boundary:        GotItContinue,
			Scores:          game.scoresWire(),
			HatSize:         len(game.Hat),
			PenaltyHoldSize: len(game.PenaltyHold),
			TurnScore:       game.turnScoreFromLog(),
			NextEntry:       &EntryWire{ID: game.CurrentEntry.ID, Text: game.CurrentEntry.Text},
			Turn:            game.turnWire(),
		}, nil
	}
	// Hat empty — no in-hand Entry and nothing left to draw (ADR 0010). Enter Turn recap
	// immediately instead of leaving the Turn clock running until timeout.
	//
	// The pending boundary predicts what confirm (confirmTurnClose) will do: a penalized Entry sits
	// in the Penalty hold (outside the Hat) until it merges back on Turn close (ADR 0018), so while
	// the hold is non-empty the Round is not over even with an empty Hat. The Round ends only when
	// both the Hat and the hold are empty. Matches the Local engine's pendingBoundary (issue 76).
	var pending gotItBoundary
	reason := recapReasonHatEmpty
	switch {
	case len(game.PenaltyHold) > 0 || len(game.Hat) > 0:
		pending = GotItContinue
	case game.Round >= TotalRounds:
		pending = GotItFinished
	default:
		pending = GotItRoundEnded
	}
	recap := r.closeTurnIntoRecap(game, now, reason, pending)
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
		Log:             game.turnLogWire(),
	}, nil
}

// GotIt scores the in-hand Entry and draws the next. There is no skip. Scoring depends on the Play
// format (see creditEntry): Teams credit the active Team; Free-for-all credits the Describer and the
// named Guesser. If the Hat empties, the Round is complete (CLAUDE.md round boundary): on Rounds 1–2
// the Game enters a scoreboard intermission before auto-advancing; on the final Round it finishes.
// Otherwise the next Entry goes to the Describer alone and the clock keeps running.
func (r *Registry) GotIt(gameID, playerID, guesserID string) (GotItResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (GotItResult, error) {
		if !game.InTurnProgress() || game.CurrentEntry == nil {
			return GotItResult{}, commandError{Code: "TURN_NOT_ACTIVE"}
		}
		if err := game.creditEntry(playerID, guesserID); err != nil {
			return GotItResult{}, err
		}
		now := r.now()
		// Record the in-hand interval on the log row for fun-stats telemetry (issues 79, 80) before
		// resolveEntryOutcome draws the next Entry (which restamps DrawnAt). Remaining clock (Clutch,
		// issue 85) is captured live here while the Deadline is still set.
		game.appendTurnLogGot(guesserID, game.inHandMs(now), max(game.Deadline.Sub(now).Milliseconds(), 0))
		// Capture the guessed Entry's text before resolveEntryOutcome draws the next one (issue 73).
		guessedText := game.CurrentEntry.Text
		r.recordProgressLocked(game)
		result, err := r.resolveEntryOutcome(game, now)
		if err != nil {
			return GotItResult{}, err
		}
		result.GuessedText = guessedText
		return result, nil
	}, guardDescriberTurn(playerID))
}

// Penalty marks the in-hand Entry as a rule-break. Behavior depends on the Game's PenaltyMode
// (issue 69, ADR 0014). Hard (ADR 0009): −1 to the active scoring unit, the Entry moves to
// Penalty hold for the rest of the Turn, then the next Entry is drawn. Easy (default): a
// frictionless discard — no deduction, no Penalty hold, no draw restriction, no turn-log row;
// the Entry returns to the Hat immediately (reshuffled) and is redrawable this Turn, possibly the
// same Entry twice. Live discards surface only as the running discard tally (the client folds it
// from the entryPenalized event), never as a per-Entry recap row.
func (r *Registry) Penalty(gameID, playerID string) (GotItResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (GotItResult, error) {
		if !game.InTurnProgress() || game.CurrentEntry == nil {
			return GotItResult{}, commandError{Code: "TURN_NOT_ACTIVE"}
		}
		now := r.now()
		if game.PenaltyMode == PenaltyModeEasy {
			returned := *game.CurrentEntry
			game.Hat = append(game.Hat, returned)
			shuffleEntries(game.Hat, r.shuffle)
			game.CurrentEntry = nil
			// Easy discards leave no recap row, so the Butterfingers fumble tally is credited to the
			// current Describer live here (Hard-mode Penalties fold from the log instead, telemetry.go).
			if game.DescriberID != "" {
				game.telemetry.creditDiscard(game.DescriberID)
			}
			r.recordProgressLocked(game)
			return r.resolveEntryOutcome(game, now)
		}
		// Hard mode: the Entry sits in the Penalty hold (outside the Hat) for the rest of the Turn,
		// then re-enters the Hat unrestricted on Turn close (ADR 0018) — no cross-Turn draw restriction.
		held := *game.CurrentEntry
		game.PenaltyHold = append(game.PenaltyHold, held)
		game.debitPenalty()
		game.appendTurnLogPenalty(game.inHandMs(now))
		r.recordProgressLocked(game)
		return r.resolveEntryOutcome(game, now)
	}, guardDescriberTurn(playerID))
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
		if game.Stage != StagePlay || !game.IntermissionUntil.IsZero() ||
			game.inRecap() || !game.InTurnProgress() || !now.After(game.Deadline) {
			continue
		}
		if game.CurrentEntry != nil {
			game.appendTurnLogMissed(*game.CurrentEntry, game.inHandMs(now))
		}
		describerID := game.DescriberID
		r.closeTurnIntoRecap(game, now, RecapReasonTimeout, GotItContinue)
		transitions = append(transitions, RecapTransition{
			GameID:      game.ID,
			DescriberID: describerID,
			Scope:       scopeFromGame(game),
			Payload:     buildTurnRecapPayload(game, true),
		})
	}
	return transitions
}

// finish advances the Game to Finished. Pointers are left as-is; the final scoreboard reads from
// the cumulative Scores and per-Round subtotals. The caller must hold the registry lock.
func (g *Game) finish(now time.Time) {
	g.Stage = StageFinished
	g.FinishedAt = now
	g.Phase = PhaseAwaitingStart
	g.CurrentEntry = nil
	g.DescriberID = ""
	g.Deadline = time.Time{}
	g.IntermissionUntil = time.Time{}
	g.clearStrokes()
}

// ScoreboardWire builds the final tally: cumulative Scores, per-Round subtotals, and the winning
// Team IDs (the Teams sharing the highest cumulative Score — more than one on a tie).
func (g *Game) scoreboardWire() *ScoreboardWire {
	best := 0
	for _, score := range g.Scores {
		if score > best {
			best = score
		}
	}
	winners := make([]string, 0, 1)
	// Iterate TeamOrder (not the map) so winners come out in a stable, roster-aligned order.
	for _, teamID := range g.TeamOrder {
		if g.Scores[teamID] == best {
			winners = append(winners, teamID)
		}
	}
	return &ScoreboardWire{
		Cumulative: g.scoresWire(),
		PerRound:   g.roundScoresWire(),
		Winners:    winners,
	}
}

// RoundTransition is a Round the server clock auto-advanced when its intermission lapsed, ready
// for the hub to broadcast as a roundStarted event. Payload is the Entry-free event body (the
// opening Turn of the new Round is awaiting Start, so no Entry is in play).
type RoundTransition struct {
	GameID  string
	Payload map[string]any
}

func guardInIntermission(g *Game) error {
	if g.Stage != StagePlay || g.IntermissionUntil.IsZero() {
		return commandError{Code: "NOT_IN_INTERMISSION"}
	}
	return nil
}

func roundStartedPayload(game *Game) map[string]any {
	return map[string]any{
		"round":   game.Round,
		"hatSize": len(game.Hat),
		"scores":  game.scoresWire(),
		"turn":    game.turnWire(),
	}
}

// StartNextRound ends the scoreboard intermission immediately and begins the next Round. Any joined
// player may trigger it; the server clock auto-advance remains the backstop.
func (r *Registry) StartNextRound(gameID string) (map[string]any, error) {
	return mutateLocked(r, gameID, func(game *Game) (map[string]any, error) {
		r.startNextRound(game)
		r.recordProgressLocked(game)
		return roundStartedPayload(game), nil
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
		if game.Stage != StagePlay || game.IntermissionUntil.IsZero() || !now.After(game.IntermissionUntil) {
			continue
		}
		r.startNextRound(game)
		r.recordProgressLocked(game)
		transitions = append(transitions, RoundTransition{
			GameID:  game.ID,
			Payload: roundStartedPayload(game),
		})
	}
	return transitions
}

// startNextRound carries the rotation forward into the next Round: it advances the Team/Describer
// pointers (so the next Team opens the Round and Turn counts even out across Rounds), refills the
// Hat from the sealed Entries in a fresh random order, ticks the Round, seeds its subtotal, and
// clears the intermission. The caller must hold the registry lock.
func (r *Registry) startNextRound(game *Game) {
	game.mergePenaltyHold(r.shuffle)
	game.endTurn() // pointer carry: next Team up, its Describer armed awaiting Start
	game.Round++
	game.RoundScores = append(game.RoundScores, game.zeroScores())
	game.refillHatFromSealed(r.shuffle)
	game.IntermissionUntil = time.Time{}
}
