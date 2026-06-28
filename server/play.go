package main

import (
	"maps"
	"slices"
	"time"
)

const (
	// totalRounds is the number of Rounds in a Game (Alias → Charades/drawing → one-word Alias).
	totalRounds = 3
)

// startPlayResult is everything a successful StartPlay produces: the new stage, the sealed Hat
// size, and the Round 1 Turn (awaiting its Describer's Start) plus zeroed Scores, so the
// stageChanged broadcast carries the opening Turn without a follow-up snapshot.
type startPlayResult struct {
	Stage   string
	HatSize int
	Round   int
	Scores  map[string]int
	Turn    turnWire
}

// StartPlay seals the Hat with whatever Entries exist (partial seal) and advances to Play,
// setting up Round 1's round-robin. In Teams, the rotation units are the Teams in roster order and
// the first Team's first member opens as Describer; in Free-for-all the units are the Players and
// each Player describes their own Turn (ADR 0008, issue 17). The opening Turn awaits Start.
func (r *Registry) StartPlay(gameID string) (startPlayResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (startPlayResult, error) {
		hat := make([]hatEntry, 0)
		for _, player := range game.Players {
			for _, draft := range game.Submissions[player.ID] {
				hat = append(hat, hatEntry{ID: newEntryID(), Text: draft.Text})
			}
		}
		game.SealedEntries = slices.Clone(hat)
		r.shuffleHat(hat)
		game.Hat = hat
		from := game.Stage
		game.Stage = StagePlay
		logStageChange(gameID, from, StagePlay)
		game.Round = 1
		game.TeamOrder = game.rotationUnitIDs()
		game.Scores = make(map[string]int, len(game.TeamOrder))
		for _, unitID := range game.TeamOrder {
			game.Scores[unitID] = 0
		}
		game.RoundScores = []map[string]int{game.zeroScores()}
		game.TeamTurns = make(map[string]int, len(game.TeamOrder))
		game.ActiveTeamIdx = 0
		game.IntermissionUntil = time.Time{}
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

// readyNextDescriber arms the active unit's next Turn and clears the clock and in-hand Entry so the
// Turn waits for Start. In Teams it picks the Describer for this Team's current Turn (its
// TeamTurns-th member, so the role rotates across Turns); a Team with no members yields a held Turn
// (DescriberID ""), which simply waits (CLAUDE.md) until the no-progress reaper backstops it. In
// Free-for-all the active unit is the Player, so that Player is the Describer (issue 17).
func (g *Game) readyNextDescriber() {
	g.TurnActive = false
	g.CurrentEntry = nil
	g.Deadline = time.Time{}
	g.clearStrokes()
	if g.PlayFormat == PlayFormatFreeForAll {
		g.DescriberID = g.activeTeamID()
		return
	}
	teamID := g.activeTeamID()
	members := g.teamMembers(teamID)
	if len(members) == 0 {
		g.DescriberID = ""
		return
	}
	g.DescriberID = members[g.TeamTurns[teamID]%len(members)].ID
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

// turnWire builds the JSON view of the current Turn without the Describer-private Entry; the
// Entry overlay is applied per-recipient by the caller (snapshot scoping or event build closure).
func (g *Game) turnWire() turnWire {
	view := turnWire{TeamID: g.activeTeamID(), DescriberID: g.DescriberID, Phase: turnPhaseAwaitingStart}
	if g.TurnActive {
		view.Phase = turnPhaseInProgress
		view.Deadline = g.Deadline.UnixMilli()
	}
	return view
}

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
	Entry   entryWire
	HatSize int
	Turn    turnWire
}

// StartTurn begins the Describer's Turn: it starts the server clock and draws the first Entry
// into the Describer's hand. The Entry stays hidden from everyone else (ADR 0002). It rejects a
// Turn already in progress and an empty Hat (nothing to describe).
func (r *Registry) StartTurn(gameID, playerID string) (startTurnResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (startTurnResult, error) {
		if game.TurnActive {
			return startTurnResult{}, commandError{Code: "TURN_ALREADY_ACTIVE"}
		}
		if len(game.Hat) == 0 {
			return startTurnResult{}, commandError{Code: "HAT_EMPTY"}
		}
		now := r.now()
		game.TurnActive = true
		game.Deadline = now.Add(game.TurnDuration)
		game.drawEntry()
		r.recordProgressLocked(game)
		var entry entryWire
		if game.CurrentEntry != nil {
			entry = entryWire{ID: game.CurrentEntry.ID, Text: game.CurrentEntry.Text}
		}
		return startTurnResult{
			Entry:   entry,
			HatSize: len(game.Hat),
			Turn:    game.turnWire(),
		}, nil
	}, guardDescriberTurn(playerID))
}

// mergePenaltyHold moves held penalized Entries back into the Hat and reshuffles. The caller
// must hold the registry lock.
func (r *Registry) mergePenaltyHold(game *Game) {
	if len(game.PenaltyHold) == 0 {
		return
	}
	game.Hat = append(game.Hat, game.PenaltyHold...)
	game.PenaltyHold = nil
	r.shuffleHat(game.Hat)
}

// entryDrawable reports whether the active scoring unit may draw e (ADR 0009).
func (g *Game) entryDrawable(e hatEntry) bool {
	if e.RestrictedFromUnitID == "" {
		return true
	}
	return e.RestrictedFromUnitID != g.activeTeamID()
}

// nextDrawableHatIndex returns the index of the first drawable Entry in the Hat, or -1.
func (g *Game) nextDrawableHatIndex() int {
	for i, entry := range g.Hat {
		if g.entryDrawable(entry) {
			return i
		}
	}
	return -1
}

// drawEntry pops the next drawable Entry from the Hat into the Describer's hand, or clears the
// hand when the Hat is empty or every remaining Entry is restricted for the active unit. The
// caller must hold the registry lock.
func (g *Game) drawEntry() {
	// A fresh Entry starts on a blank canvas; clearing here covers Start (first draw), Got it (next
	// Entry), and the empty-Hat clear in one place — the buffer lifecycle rides the Entry's.
	g.clearStrokes()
	idx := g.nextDrawableHatIndex()
	if idx < 0 {
		g.CurrentEntry = nil
		return
	}
	entry := g.Hat[idx]
	g.Hat = append(g.Hat[:idx], g.Hat[idx+1:]...)
	g.CurrentEntry = &entry
}

// gotItBoundary classifies what a scored Entry did to the game beyond continuing the Turn.
type gotItBoundary int

const (
	gotItContinue   gotItBoundary = iota // the Turn continues; the next Entry is in the Describer's hand
	gotItTurnEnded                       // the Hat is empty but Penalty hold remains; the Turn ends immediately
	gotItRoundEnded                      // the Hat emptied; a scoreboard intermission precedes the next Round
	gotItFinished                        // the Hat emptied on the final Round; the Game is over
)

// gotItResult carries the outcome of a scored Entry. Boundary says whether the Turn continues,
// the Round ended (intermission), or the Game finished; the remaining fields are populated to
// match. While the Turn continues only NextEntry/Turn/HatSize/Scores are meaningful.
type gotItResult struct {
	Boundary gotItBoundary
	Scores   map[string]int
	HatSize  int
	Turn     turnWire
	// Turn-continues only:
	NextEntry *entryWire // the next in-hand Entry (Describer-private)
	// Round-ended only:
	Round                int              // the Round that just finished
	RoundScores          []map[string]int // per-Round subtotals through the finished Round
	IntermissionDeadline int64            // unix millis the next Round auto-advances at
	// Finished only:
	Scoreboard *scoreboardWire
}

// creditEntry awards the points for a guessed Entry to the cumulative Scores and the current
// Round's subtotal. Teams: +1 to the active Team (guesserID ignored). Free-for-all (ADR 0008,
// issue 17): +2 to the Describer and +1 to the credited Guesser, who must be another Player — the
// Describer bonus avoids perpetual ties in two-Player games. The caller must hold the registry lock.
func (g *Game) creditEntry(describerID, guesserID string) error {
	round := g.RoundScores[g.Round-1]
	if g.PlayFormat != PlayFormatFreeForAll {
		unit := g.activeTeamID()
		g.Scores[unit]++
		round[unit]++
		return nil
	}
	if guesserID == "" || guesserID == describerID || g.playerByID(guesserID) == nil {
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
func (r *Registry) resolveEntryOutcome(gameID string, game *Game, now time.Time) (gotItResult, error) {
	game.drawEntry()
	if game.CurrentEntry != nil {
		return gotItResult{
			Boundary:  gotItContinue,
			Scores:    game.scoresWire(),
			HatSize:   len(game.Hat),
			NextEntry: &entryWire{ID: game.CurrentEntry.ID, Text: game.CurrentEntry.Text},
			Turn:      game.turnWire(),
		}, nil
	}
	if len(game.Hat) > 0 {
		// Every remaining Entry is restricted for this unit; the Turn continues with no in-hand Entry.
		return gotItResult{
			Boundary: gotItContinue,
			Scores:   game.scoresWire(),
			HatSize:  len(game.Hat),
			Turn:     game.turnWire(),
		}, nil
	}
	if len(game.PenaltyHold) > 0 {
		r.mergePenaltyHold(game)
		game.endTurn()
		return gotItResult{
			Boundary: gotItTurnEnded,
			Scores:   game.scoresWire(),
			HatSize:  len(game.Hat),
			Turn:     game.turnWire(),
		}, nil
	}
	if game.Round >= totalRounds {
		r.mergePenaltyHold(game)
		from := game.Stage
		game.finish()
		logStageChange(gameID, from, StageFinished)
		return gotItResult{
			Boundary:   gotItFinished,
			Scores:     game.scoresWire(),
			Scoreboard: game.scoreboardWire(),
		}, nil
	}
	r.mergePenaltyHold(game)
	game.TurnActive = false
	game.Deadline = time.Time{}
	game.IntermissionUntil = now.Add(game.IntermissionDuration)
	return gotItResult{
		Boundary:             gotItRoundEnded,
		Scores:               game.scoresWire(),
		Round:                game.Round,
		RoundScores:          game.roundScoresWire(),
		IntermissionDeadline: game.IntermissionUntil.UnixMilli(),
	}, nil
}

// GotIt scores the in-hand Entry and draws the next. There is no skip. Scoring depends on the Play
// format (see creditEntry): Teams credit the active Team; Free-for-all credits the Describer and the
// named Guesser. If the Hat empties, the Round is complete (CLAUDE.md round boundary): on Rounds 1–2
// the Game enters a scoreboard intermission before auto-advancing; on the final Round it finishes.
// Otherwise the next Entry goes to the Describer alone and the clock keeps running.
func (r *Registry) GotIt(gameID, playerID, guesserID string) (gotItResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (gotItResult, error) {
		if !game.TurnActive || game.CurrentEntry == nil {
			return gotItResult{}, commandError{Code: "TURN_NOT_ACTIVE"}
		}
		if err := game.creditEntry(playerID, guesserID); err != nil {
			return gotItResult{}, err
		}
		now := r.now()
		r.recordProgressLocked(game)
		return r.resolveEntryOutcome(gameID, game, now)
	}, guardDescriberTurn(playerID))
}

// Penalty marks the in-hand Entry as a rule-break: −1 to the active scoring unit, the Entry moves
// to Penalty hold for the rest of the Turn, and the next Entry is drawn (ADR 0009, issue 37).
func (r *Registry) Penalty(gameID, playerID string) (gotItResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (gotItResult, error) {
		if !game.TurnActive || game.CurrentEntry == nil {
			return gotItResult{}, commandError{Code: "TURN_NOT_ACTIVE"}
		}
		held := *game.CurrentEntry
		held.RestrictedFromUnitID = game.activeTeamID()
		game.PenaltyHold = append(game.PenaltyHold, held)
		game.syncSealedRestriction(held.ID, held.RestrictedFromUnitID)
		game.debitPenalty()
		now := r.now()
		r.recordProgressLocked(game)
		return r.resolveEntryOutcome(gameID, game, now)
	}, guardDescriberTurn(playerID))
}

// turnTransition is a Turn that the server clock ended on its own (the deadline lapsed), ready
// for the hub to broadcast as a turnEnded event. Payload is the fully built, Entry-free event
// body (the next Turn is awaiting Start, so no Entry is in play).
type turnTransition struct {
	GameID  string
	Round   int
	TeamID  string
	Payload map[string]any
}

// ExpireTurns ends every in-progress Turn whose deadline has lapsed: the in-hand Entry returns
// to the Hat (no steal), the Turn passes to the next Team, and the no-progress clock is bumped.
// It mirrors SweepGrace — the server owns the clock, so a driver ticks this and the hub fans out
// the returned transitions. It returns one transition per Turn that actually expired.
func (r *Registry) ExpireTurns(now time.Time) []turnTransition {
	r.mu.Lock()
	defer r.mu.Unlock()
	transitions := make([]turnTransition, 0)
	for _, game := range r.games {
		if game.Stage != StagePlay || !game.IntermissionUntil.IsZero() || !game.TurnActive || !now.After(game.Deadline) {
			continue
		}
		if game.CurrentEntry != nil {
			// The timed-out Entry goes back into the Hat (no steal); it can come out again later.
			game.Hat = append(game.Hat, *game.CurrentEntry)
		}
		round := game.Round
		teamID := game.activeTeamID()
		r.mergePenaltyHold(game)
		game.endTurn()
		r.recordProgressLocked(game)
		transitions = append(transitions, turnTransition{
			GameID: game.ID,
			Round:  round,
			TeamID: teamID,
			Payload: map[string]any{
				"reason":  turnEndTimeout,
				"scores":  game.scoresWire(),
				"hatSize": len(game.Hat),
				"turn":    game.turnWire(),
			},
		})
	}
	return transitions
}

// finish advances the Game to Finished. Pointers are left as-is; the final scoreboard reads from
// the cumulative Scores and per-Round subtotals. The caller must hold the registry lock.
func (g *Game) finish() {
	if g.TurnActive {
		g.TurnActive = false
		g.Deadline = time.Time{}
	}
	g.Stage = StageFinished
	g.TurnActive = false
	g.CurrentEntry = nil
	g.DescriberID = ""
	g.Deadline = time.Time{}
	g.IntermissionUntil = time.Time{}
	g.clearStrokes()
}

// scoreboardWire builds the final tally: cumulative Scores, per-Round subtotals, and the winning
// Team IDs (the Teams sharing the highest cumulative Score — more than one on a tie).
func (g *Game) scoreboardWire() *scoreboardWire {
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
	return &scoreboardWire{
		Cumulative: g.scoresWire(),
		PerRound:   g.roundScoresWire(),
		Winners:    winners,
	}
}

// roundTransition is a Round the server clock auto-advanced when its intermission lapsed, ready
// for the hub to broadcast as a roundStarted event. Payload is the Entry-free event body (the
// opening Turn of the new Round is awaiting Start, so no Entry is in play).
type roundTransition struct {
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
func (r *Registry) AdvanceIntermissions(now time.Time) []roundTransition {
	r.mu.Lock()
	defer r.mu.Unlock()
	transitions := make([]roundTransition, 0)
	for _, game := range r.games {
		if game.Stage != StagePlay || game.IntermissionUntil.IsZero() || !now.After(game.IntermissionUntil) {
			continue
		}
		r.startNextRound(game)
		r.recordProgressLocked(game)
		transitions = append(transitions, roundTransition{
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
	r.mergePenaltyHold(game)
	game.endTurn() // pointer carry: next Team up, its Describer armed awaiting Start
	game.Round++
	game.RoundScores = append(game.RoundScores, game.zeroScores())
	game.Hat = slices.Clone(game.SealedEntries)
	r.shuffleHat(game.Hat)
	game.IntermissionUntil = time.Time{}
}

// shuffleHat randomizes Entry draw order in place. The caller must hold the registry lock.
func (r *Registry) shuffleHat(entries []hatEntry) {
	if len(entries) <= 1 {
		return
	}
	r.shuffle(len(entries), func(i, j int) {
		entries[i], entries[j] = entries[j], entries[i]
	})
}
