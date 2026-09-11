package registry

import (
	"github.com/dasdy/hat-game/server/domain"
)

// Outbound wire views: the mapping from the domain model to the JSON DTOs in wire.go.
//
// These are free functions taking a *domain.Game rather than methods on it. The model is the
// input to a projection, not the author of it, which is what let phase 2 lift Game into the
// domain package with no wire vocabulary travelling along (ADR 0013). It also means this file is
// the whole outbound surface: if a Game field reaches a client, it goes through here.
//
// Every function reads live Game fields, so the caller must hold the registry lock.

// rosterView builds the wire view of a Player against a Game's current Host.
func rosterView(game *domain.Game, player *domain.Player) RosterPlayer {
	return RosterPlayer{
		ID:        player.ID,
		Nickname:  player.Nickname,
		TeamID:    player.TeamID,
		IsHost:    game.HostID == player.ID,
		Connected: player.Connected,
	}
}

func teamWire(t domain.Team) TeamWire {
	return TeamWire(t)
}

func teamsWire(game *domain.Game) []TeamWire {
	out := make([]TeamWire, 0, len(game.Teams))
	for _, team := range game.Teams {
		out = append(out, teamWire(team))
	}
	return out
}

func settingsWire(game *domain.Game) SettingsWire {
	return SettingsWire{
		EntriesPerPlayer: game.EntriesPerPlayer,
		TurnDurationSec:  int(game.TurnDuration.Seconds()),
		PlayFormat:       game.PlayFormat.String(),
		Round2Mode:       game.Round2Mode.String(),
		PenaltyMode:      game.PenaltyMode.String(),
	}
}

func submissionProgressWire(game *domain.Game) SubmissionProgressWire {
	players := make([]SubmissionPlayerWire, 0, len(game.Players))
	doneCount := 0
	for _, player := range game.Players {
		count := len(game.Submissions[player.ID])
		done := count >= game.EntriesPerPlayer
		if done {
			doneCount++
		}
		players = append(players, SubmissionPlayerWire{
			PlayerID: player.ID,
			Count:    count,
			Done:     done,
		})
	}
	return SubmissionProgressWire{
		DoneCount:    doneCount,
		TotalPlayers: len(game.Players),
		Players:      players,
	}
}

func myEntriesWire(game *domain.Game, playerID string) []EntryWire {
	drafts := game.Submissions[playerID]
	out := make([]EntryWire, 0, len(drafts))
	for _, draft := range drafts {
		out = append(out, EntryWire(draft))
	}
	return out
}

// scoreboardWire builds the final tally: cumulative Scores, per-Round subtotals, and the winning
// Team IDs (the Teams sharing the highest cumulative Score — more than one on a tie).
func scoreboardWire(game *domain.Game) *ScoreboardWire {
	best := 0
	for _, score := range game.Scores {
		if score > best {
			best = score
		}
	}
	winners := make([]string, 0, 1)
	// Iterate TeamOrder (not the map) so winners come out in a stable, roster-aligned order.
	for _, teamID := range game.TeamOrder {
		if game.Scores[teamID] == best {
			winners = append(winners, teamID)
		}
	}
	return &ScoreboardWire{
		Cumulative: game.ScoresCopy(),
		PerRound:   game.RoundScoresCopy(),
		Winners:    winners,
	}
}

// turnWire builds the JSON view of the current Turn without the Describer-private Entry; the
// Entry overlay is applied per-recipient by the caller (snapshot scoping or the event build
// closure).
func turnWire(game *domain.Game) TurnWire {
	view := TurnWire{
		TeamID:      game.ActiveTeamID(),
		DescriberID: game.DescriberID,
		Phase:       game.Phase.String(),
	}
	switch game.Phase {
	case domain.PhaseRecap:
		if !game.RecapDeadline.IsZero() {
			view.RecapDeadline = game.RecapDeadline.UnixMilli()
		}
	case domain.PhaseInProgress:
		view.Deadline = game.Deadline.UnixMilli()
	case domain.PhaseAwaitingStart:
		// A pending Round carry-over surfaces the leftover time so the awaitingStart splash can
		// tell players the resumed Turn will run only that long (issue 75, ADR 0016).
		if game.CarryRemaining > 0 {
			view.CarryRemainingMs = game.CarryRemaining.Milliseconds()
		}
	}
	return view
}

func snapshotTurnRecapSummary(game *domain.Game) *TurnRecapSummaryWire {
	if !game.InRecap() {
		return nil
	}
	return &TurnRecapSummaryWire{
		Reason:         game.RecapReason,
		TurnScore:      game.TurnScoreFromLog(),
		WordsReturning: game.WordsReturningFromLog(),
	}
}

func recapDeadlineForSnapshot(game *domain.Game) int64 {
	if !game.InRecap() || game.RecapDeadline.IsZero() {
		return 0
	}
	return game.RecapDeadline.UnixMilli()
}

// turnLogWire maps each recap row to its wire view, field by field, so the server-internal
// InHandMs telemetry (issues 79, 80) never reaches the wire (ADR 0002).
func turnLogWire(game *domain.Game) []TurnLogEntryWire {
	out := make([]TurnLogEntryWire, 0, len(game.TurnLog))
	for _, row := range game.TurnLog {
		out = append(out, TurnLogEntryWire{
			EntryID:   row.EntryID,
			Text:      row.Text,
			Outcome:   row.Outcome,
			GuesserID: row.GuesserID,
		})
	}
	return out
}

// buildSnapshot assembles the base roster view, before per-recipient scoping.
func buildSnapshot(game *domain.Game) SnapshotPayload {
	players := make([]RosterPlayer, 0, len(game.Players))
	for _, player := range game.Players {
		players = append(players, rosterView(game, player))
	}
	return SnapshotPayload{
		ID:                      game.ID,
		JoinCode:                game.JoinCode,
		Stage:                   game.Stage.String(),
		HostID:                  game.HostID,
		PlayFormat:              game.PlayFormat.String(),
		Round2Mode:              game.Round2Mode.String(),
		PenaltyMode:             game.PenaltyMode.String(),
		Teams:                   teamsWire(game),
		Players:                 players,
		TurnDurationSec:         int(game.TurnDuration.Seconds()),
		RecapDurationSec:        int(game.RecapDuration.Seconds()),
		IntermissionDurationSec: int(game.IntermissionDuration.Seconds()),
		EntriesPerPlayer:        game.EntriesPerPlayer,
		SubmissionProgress:      submissionProgressForSnapshot(game),
		HatSize:                 len(game.Hat),
		Round:                   game.Round,
		Scores:                  scoresForSnapshot(game),
		Turn:                    turnForSnapshot(game),
		TurnScore:               turnScoreForSnapshot(game),
		TurnGuessed:             turnGuessedForSnapshot(game),
		RecapDeadline:           recapDeadlineForSnapshot(game),
		TurnRecap:               snapshotTurnRecapSummary(game),
		RoundScores:             roundScoresForSnapshot(game),
		IntermissionDeadline:    intermissionDeadlineForSnapshot(game),
		Scoreboard:              scoreboardForSnapshot(game),
		Stats:                   statsForSnapshot(game),
		Strokes:                 strokesForSnapshot(game),
		CanvasGen:               canvasGenForSnapshot(game),
	}
}

// strokesForSnapshot returns the Drawing-canvas buffer (completed strokes plus the in-progress
// one) during a Round 2 Drawing Turn, or nil otherwise so the field is omitted. It lets a
// reconnecting client rebuild the live canvas (issue 11, ADR 0005).
func strokesForSnapshot(game *domain.Game) []StrokeWire {
	if game.Stage != domain.StagePlay || game.Round != domain.DrawingRound || game.Round2Mode != domain.Round2ModeDrawing {
		return nil
	}
	if len(game.Strokes) == 0 && game.LiveStroke == nil {
		return nil
	}
	return strokesToWire(game.CanvasStrokes())
}

func canvasGenForSnapshot(game *domain.Game) uint64 {
	if game.Stage != domain.StagePlay || game.Round != domain.DrawingRound || game.Round2Mode != domain.Round2ModeDrawing {
		return 0
	}
	return game.CanvasGen
}

// scoresForSnapshot returns the Score map during Play, or nil otherwise so the field is omitted.
func scoresForSnapshot(game *domain.Game) map[string]int {
	if game.Stage != domain.StagePlay {
		return nil
	}
	return game.ScoresCopy()
}

// turnForSnapshot returns the base (Entry-free) Turn view during an active Round, or nil during a
// between-Rounds intermission and outside Play. The Describer-private Entry is overlaid
// per-recipient by ScopeSnapshot.
func turnForSnapshot(game *domain.Game) *TurnWire {
	if game.Stage != domain.StagePlay || !game.IntermissionUntil.IsZero() {
		return nil
	}
	if !game.InTurnProgress() && !game.InRecap() && game.DescriberID == "" {
		return nil
	}
	turn := turnWire(game)
	return &turn
}

// turnScoreForSnapshot returns the running net Score of the in-progress Turn so a mid-Turn
// reconnect shows the live turn HUD, or 0 otherwise (omitted from the wire when zero).
func turnScoreForSnapshot(game *domain.Game) int {
	if game.Stage != domain.StagePlay || !game.InTurnProgress() || game.InRecap() {
		return 0
	}
	return game.TurnScoreFromLog()
}

// turnGuessedForSnapshot returns the text of the Entries guessed this Turn (issue 73), so a
// reconnecting or newly-opened client can populate the info drawer's guessed list. Public — a
// guessed Entry is no longer secret (ADR 0002); never the Hat, in-hand, or Penalty-hold Entries.
// Scoped like turnScoreForSnapshot: only during the in-progress Turn (cleared at Turn end and in
// recap), so the event-fold and snapshot paths agree that the list belongs to the live Turn.
func turnGuessedForSnapshot(game *domain.Game) []string {
	if game.Stage != domain.StagePlay || !game.InTurnProgress() || game.InRecap() {
		return nil
	}
	out := make([]string, 0, len(game.TurnLog))
	for _, row := range game.TurnLog {
		if row.Outcome == domain.TurnOutcomeGot {
			out = append(out, row.Text)
		}
	}
	return out
}

// roundScoresForSnapshot returns the per-Round subtotals during Play (so a client can render the
// scoreboard at any point in Play), or nil otherwise.
func roundScoresForSnapshot(game *domain.Game) []map[string]int {
	if game.Stage != domain.StagePlay {
		return nil
	}
	return game.RoundScoresCopy()
}

// intermissionDeadlineForSnapshot returns the auto-advance deadline (unix millis) during a
// between-Rounds intermission, or 0 when no intermission is in flight.
func intermissionDeadlineForSnapshot(game *domain.Game) int64 {
	if game.Stage != domain.StagePlay || game.IntermissionUntil.IsZero() {
		return 0
	}
	return game.IntermissionUntil.UnixMilli()
}

// scoreboardForSnapshot returns the final tally once the Game is Finished, or nil otherwise.
func scoreboardForSnapshot(game *domain.Game) *ScoreboardWire {
	if game.Stage != domain.StageFinished {
		return nil
	}
	return scoreboardWire(game)
}

// statsForSnapshot returns the fun-stats / awards payload once the Game is Finished, or nil
// otherwise (issues 79, 80). Per-Entry text is assembled here only — the Game is over and every
// Entry is revealed (ADR 0002, 0012).
func statsForSnapshot(game *domain.Game) *GameStatsWire {
	if game.Stage != domain.StageFinished {
		return nil
	}
	return gameStatsWire(game.BuildStats())
}

func submissionProgressForSnapshot(game *domain.Game) *SubmissionProgressWire {
	if game.Stage != domain.StageSubmission {
		return nil
	}
	progress := submissionProgressWire(game)
	return &progress
}

// gameStatsWire projects the telemetry subsystem's awards result onto the wire (issues 79, 80).
//
// Only the subject level is a real struct conversion (Go ignores tags when converting), so only
// there does adding a field to one side without the other stop compiling, the way
// StrokePointsToWire does for drawing samples. The two levels above it are mapped field by field:
// StatCallout and statCalloutWire differ in their Subjects element type, so no conversion is
// available, and a field added to StatCallout alone would be silently dropped here.
func gameStatsWire(stats *domain.GameStats) *GameStatsWire {
	if stats == nil {
		return nil
	}
	callouts := make([]statCalloutWire, len(stats.Callouts))
	for i, callout := range stats.Callouts {
		subjects := make([]statSubjectWire, len(callout.Subjects))
		for j, subject := range callout.Subjects {
			subjects[j] = statSubjectWire(subject)
		}
		callouts[i] = statCalloutWire{
			Code:        callout.Code,
			Subjects:    subjects,
			Value:       callout.Value,
			ValueFormat: callout.ValueFormat,
		}
	}
	return &GameStatsWire{Callouts: callouts}
}
