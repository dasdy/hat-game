package registry

// ScopedSnapshot builds the per-recipient connect/resnapshot view under the registry lock, so the
// live Game (Stage, Submissions) is never read while another command mutates it. Building the base
// roster (buildSnapshot) and applying the per-recipient overlay (ScopeSnapshot) must share one
// lock hold; doing them separately reintroduces the race a hub-side ScopeSnapshot would create.
func (r *Registry) ScopedSnapshot(gameID, recipientPlayerID string) (SnapshotPayload, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	game, exists := r.games[gameID]
	if !exists {
		return SnapshotPayload{}, false
	}
	return scopeSnapshot(game.buildSnapshot(), game, recipientPlayerID), true
}

// ScopeOf captures the immutable scoping state an event fan-out needs, under the registry lock,
// so the hub never reads the live Game during a broadcast (ADR 0002). It returns false for an
// unknown Game.
func (r *Registry) ScopeOf(gameID string) (GameScope, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	game, exists := r.games[gameID]
	if !exists {
		return GameScope{}, false
	}
	return scopeFromGame(game), true
}

// buildSnapshot assembles the base roster view. The caller must hold the registry lock.
func (g *Game) buildSnapshot() SnapshotPayload {
	players := make([]RosterPlayer, 0, len(g.Players))
	for _, player := range g.Players {
		players = append(players, g.rosterView(player))
	}
	return SnapshotPayload{
		ID:                      g.ID,
		JoinCode:                g.JoinCode,
		Stage:                   g.Stage.String(),
		HostID:                  g.HostID,
		PlayFormat:              g.PlayFormat.String(),
		Round2Mode:              g.Round2Mode.String(),
		PenaltyMode:             g.PenaltyMode.String(),
		Teams:                   g.teamsWire(),
		Players:                 players,
		TurnDurationSec:         int(g.TurnDuration.Seconds()),
		RecapDurationSec:        int(g.RecapDuration.Seconds()),
		IntermissionDurationSec: int(g.IntermissionDuration.Seconds()),
		EntriesPerPlayer:        g.entriesPerPlayerForSnapshot(),
		SubmissionProgress:      g.submissionProgressForSnapshot(),
		HatSize:                 len(g.Hat),
		Round:                   g.Round,
		Scores:                  g.scoresForSnapshot(),
		Turn:                    g.turnForSnapshot(),
		TurnScore:               g.turnScoreForSnapshot(),
		TurnGuessed:             g.turnGuessedForSnapshot(),
		RecapDeadline:           g.recapDeadlineForSnapshot(),
		TurnRecap:               g.snapshotTurnRecapSummary(),
		RoundScores:             g.roundScoresForSnapshot(),
		IntermissionDeadline:    g.intermissionDeadlineForSnapshot(),
		Scoreboard:              g.scoreboardForSnapshot(),
		Stats:                   g.statsForSnapshot(),
		Strokes:                 g.strokesForSnapshot(),
	}
}

// strokesForSnapshot returns the Drawing-canvas buffer (completed strokes plus the in-progress
// one) during a Round 2 Drawing Turn, or nil otherwise so the field is omitted. It lets a
// reconnecting client rebuild the live canvas (issue 11, ADR 0005).
func (g *Game) strokesForSnapshot() []StrokeWire {
	if g.Stage != StagePlay || g.Round != DrawingRound || g.Round2Mode != Round2ModeDrawing {
		return nil
	}
	if len(g.Strokes) == 0 && g.LiveStroke == nil {
		return nil
	}
	return strokesToWire(g.canvasStrokes())
}

// scoresForSnapshot returns the Score map during Play, or nil otherwise so the field is omitted.
func (g *Game) scoresForSnapshot() map[string]int {
	if g.Stage != StagePlay {
		return nil
	}
	return g.scoresWire()
}

// turnForSnapshot returns the base (Entry-free) Turn view during an active Round, or nil during a
// between-Rounds intermission and outside Play. The Describer-private Entry is overlaid
// per-recipient by ScopeSnapshot.
func (g *Game) turnForSnapshot() *TurnWire {
	if g.Stage != StagePlay || !g.IntermissionUntil.IsZero() {
		return nil
	}
	if !g.InTurnProgress() && !g.inRecap() && g.DescriberID == "" {
		return nil
	}
	turn := g.turnWire()
	return &turn
}

// turnScoreForSnapshot returns the running net Score of the in-progress Turn so a mid-Turn
// reconnect shows the live turn HUD, or 0 otherwise (omitted from the wire when zero).
func (g *Game) turnScoreForSnapshot() int {
	if g.Stage != StagePlay || !g.InTurnProgress() || g.inRecap() {
		return 0
	}
	return g.turnScoreFromLog()
}

// turnGuessedForSnapshot returns the text of the Entries guessed this Turn (issue 73), so a
// reconnecting or newly-opened client can populate the info drawer's guessed list. Public — a
// guessed Entry is no longer secret (ADR 0002); never the Hat, in-hand, or Penalty-hold Entries.
// Scoped like turnScoreForSnapshot: only during the in-progress Turn (cleared at Turn end and in
// recap), so the event-fold and snapshot paths agree that the list belongs to the live Turn.
func (g *Game) turnGuessedForSnapshot() []string {
	if g.Stage != StagePlay || !g.InTurnProgress() || g.inRecap() {
		return nil
	}
	out := make([]string, 0, len(g.TurnLog))
	for _, row := range g.TurnLog {
		if row.Outcome == TurnOutcomeGot {
			out = append(out, row.Text)
		}
	}
	return out
}

// roundScoresForSnapshot returns the per-Round subtotals during Play (so a client can render the
// scoreboard at any point in Play), or nil otherwise.
func (g *Game) roundScoresForSnapshot() []map[string]int {
	if g.Stage != StagePlay {
		return nil
	}
	return g.roundScoresWire()
}

// intermissionDeadlineForSnapshot returns the auto-advance deadline (unix millis) during a
// between-Rounds intermission, or 0 when no intermission is in flight.
func (g *Game) intermissionDeadlineForSnapshot() int64 {
	if g.Stage != StagePlay || g.IntermissionUntil.IsZero() {
		return 0
	}
	return g.IntermissionUntil.UnixMilli()
}

// scoreboardForSnapshot returns the final tally once the Game is Finished, or nil otherwise.
func (g *Game) scoreboardForSnapshot() *ScoreboardWire {
	if g.Stage != StageFinished {
		return nil
	}
	return g.scoreboardWire()
}

// statsForSnapshot returns the fun-stats / awards payload once the Game is Finished, or nil
// otherwise (issues 79, 80). Per-Entry text is assembled here only — the Game is over and every
// Entry is revealed (ADR 0002, 0012).
func (g *Game) statsForSnapshot() *GameStatsWire {
	if g.Stage != StageFinished {
		return nil
	}
	return g.telemetry.buildGameStats(g.Players, g.SealedEntries)
}

func (g *Game) entriesPerPlayerForSnapshot() int {
	return g.EntriesPerPlayer
}

func (g *Game) submissionProgressForSnapshot() *SubmissionProgressWire {
	if g.Stage != StageSubmission {
		return nil
	}
	progress := g.submissionProgressWire()
	return &progress
}
