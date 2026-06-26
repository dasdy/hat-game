package main

import (
	"maps"
	"slices"
	"time"
)

const (
	// turnDuration is the timed window for one Turn (CONTEXT.md default 60s; issue 08 makes it
	// Host-configurable). The server owns this clock — clients only render the countdown.
	turnDuration = 60 * time.Second
	// totalRounds is the number of Rounds in a Game (Alias → Charades/drawing → one-word Alias).
	totalRounds = 3
	// intermissionDuration is the scoreboard pause between Rounds before the next Round
	// auto-advances (the Host does not gate pacing). The server owns this clock too.
	intermissionDuration = 8 * time.Second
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
// setting up Round 1's round-robin: Teams take Turns in roster order, and the first Team's
// first member is the opening Describer (awaiting their Start).
func (r *Registry) StartPlay(gameID string) (startPlayResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return startPlayResult{}, commandError{Code: "GAME_NOT_FOUND"}
	}
	if game.Stage != StageSubmission {
		return startPlayResult{}, commandError{Code: "WRONG_STAGE"}
	}
	hat := make([]hatEntry, 0)
	for _, player := range game.Players {
		for _, draft := range game.Submissions[player.ID] {
			hat = append(hat, hatEntry{ID: newEntryID(), Text: draft.Text})
		}
	}
	game.Hat = hat
	game.SealedEntries = slices.Clone(hat)
	game.Stage = StagePlay
	game.Round = 1
	game.TeamOrder = make([]string, 0, len(game.Teams))
	game.Scores = make(map[string]int, len(game.Teams))
	for _, team := range game.Teams {
		game.TeamOrder = append(game.TeamOrder, team.ID)
		game.Scores[team.ID] = 0
	}
	game.RoundScores = []map[string]int{game.zeroScores()}
	game.TeamTurns = make(map[string]int, len(game.Teams))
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
}

// readyNextDescriber arms the active Team's next Turn: it picks the Describer for this Team's
// current Turn (its TeamTurns-th member, so the role rotates across Turns) and clears the clock
// and in-hand Entry so the Turn waits for Start. A Team with no members yields a held Turn
// (DescriberID ""), which simply waits (CLAUDE.md) until the no-progress reaper backstops it.
func (g *Game) readyNextDescriber() {
	g.TurnActive = false
	g.CurrentEntry = nil
	g.Deadline = time.Time{}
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
	r.mu.Lock()
	defer r.mu.Unlock()
	game, err := r.requireDescriberTurn(gameID, playerID)
	if err != nil {
		return startTurnResult{}, err
	}
	if game.TurnActive {
		return startTurnResult{}, commandError{Code: "TURN_ALREADY_ACTIVE"}
	}
	if len(game.Hat) == 0 {
		return startTurnResult{}, commandError{Code: "HAT_EMPTY"}
	}
	now := r.now()
	game.TurnActive = true
	game.Deadline = now.Add(turnDuration)
	game.drawEntry()
	r.recordProgressLocked(game)
	return startTurnResult{
		Entry:   entryWire{ID: game.CurrentEntry.ID, Text: game.CurrentEntry.Text},
		HatSize: len(game.Hat),
		Turn:    game.turnWire(),
	}, nil
}

// drawEntry pops the next Entry from the Hat into the Describer's hand, or clears the hand when
// the Hat is empty. The caller must hold the registry lock.
func (g *Game) drawEntry() {
	if len(g.Hat) == 0 {
		g.CurrentEntry = nil
		return
	}
	entry := g.Hat[0]
	g.Hat = g.Hat[1:]
	g.CurrentEntry = &entry
}

// Boundary classifies what a scored Entry did to the game beyond continuing the Turn.
const (
	boundaryContinue   = ""           // the Turn continues; the next Entry is in the Describer's hand
	boundaryRoundEnded = "roundEnded" // the Hat emptied; a scoreboard intermission precedes the next Round
	boundaryFinished   = "finished"   // the Hat emptied on the final Round; the Game is over
)

// gotItResult carries the outcome of a scored Entry. Boundary says whether the Turn continues,
// the Round ended (intermission), or the Game finished; the remaining fields are populated to
// match. While the Turn continues only NextEntry/Turn/HatSize/Scores are meaningful.
type gotItResult struct {
	Boundary string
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

// GotIt scores the in-hand Entry (+1 to the active Team) and draws the next. There is no skip.
// If the Hat empties, the Round is complete (CLAUDE.md round boundary): on Rounds 1–2 the Game
// enters a scoreboard intermission before auto-advancing; on the final Round it finishes.
// Otherwise the next Entry goes to the Describer alone and the clock keeps running.
func (r *Registry) GotIt(gameID, playerID string) (gotItResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, err := r.requireDescriberTurn(gameID, playerID)
	if err != nil {
		return gotItResult{}, err
	}
	if !game.TurnActive || game.CurrentEntry == nil {
		return gotItResult{}, commandError{Code: "TURN_NOT_ACTIVE"}
	}
	now := r.now()
	game.Scores[game.activeTeamID()]++
	game.RoundScores[game.Round-1][game.activeTeamID()]++
	r.recordProgressLocked(game)
	game.drawEntry()
	if game.CurrentEntry != nil {
		return gotItResult{
			Boundary:  boundaryContinue,
			Scores:    game.scoresWire(),
			HatSize:   len(game.Hat),
			NextEntry: &entryWire{ID: game.CurrentEntry.ID, Text: game.CurrentEntry.Text},
			Turn:      game.turnWire(),
		}, nil
	}
	// The Hat is empty: the Round is complete. The final Round ends the Game; otherwise a
	// scoreboard intermission precedes the auto-advance to the next Round.
	if game.Round >= totalRounds {
		game.finish()
		return gotItResult{
			Boundary:   boundaryFinished,
			Scores:     game.scoresWire(),
			Scoreboard: game.scoreboardWire(),
		}, nil
	}
	// Close the Turn before the intermission so the lapsed Turn deadline can't trip ExpireTurns
	// mid-intermission (which would double-advance the rotation). The next Round arms a fresh
	// Turn when AdvanceIntermissions fires.
	game.TurnActive = false
	game.Deadline = time.Time{}
	game.IntermissionUntil = now.Add(intermissionDuration)
	return gotItResult{
		Boundary:             boundaryRoundEnded,
		Scores:               game.scoresWire(),
		Round:                game.Round,
		RoundScores:          game.roundScoresWire(),
		IntermissionDeadline: game.IntermissionUntil.UnixMilli(),
	}, nil
}

// turnTransition is a Turn that the server clock ended on its own (the deadline lapsed), ready
// for the hub to broadcast as a turnEnded event. Payload is the fully built, Entry-free event
// body (the next Turn is awaiting Start, so no Entry is in play).
type turnTransition struct {
	GameID  string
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
		game.endTurn()
		r.recordProgressLocked(game)
		transitions = append(transitions, turnTransition{
			GameID: game.ID,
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
	g.Stage = StageFinished
	g.TurnActive = false
	g.CurrentEntry = nil
	g.DescriberID = ""
	g.Deadline = time.Time{}
	g.IntermissionUntil = time.Time{}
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
		game.startNextRound()
		r.recordProgressLocked(game)
		transitions = append(transitions, roundTransition{
			GameID: game.ID,
			Payload: map[string]any{
				"round":   game.Round,
				"hatSize": len(game.Hat),
				"scores":  game.scoresWire(),
				"turn":    game.turnWire(),
			},
		})
	}
	return transitions
}

// startNextRound carries the rotation forward into the next Round: it advances the Team/Describer
// pointers (so the next Team opens the Round and Turn counts even out across Rounds), refills the
// Hat from the sealed Entries, ticks the Round, seeds its subtotal, and clears the intermission.
// The caller must hold the registry lock.
func (g *Game) startNextRound() {
	g.endTurn() // pointer carry: next Team up, its Describer armed awaiting Start
	g.Round++
	g.RoundScores = append(g.RoundScores, g.zeroScores())
	g.Hat = slices.Clone(g.SealedEntries)
	g.IntermissionUntil = time.Time{}
}
