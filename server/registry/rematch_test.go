package registry

import (
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

// reachFinished plays one Got it and ends the Game, returning the Game ID and the Host.
func reachFinished(t *testing.T, reg *Registry) (string, string) {
	t.Helper()
	gameID, describer := devReachPlay(t, reg, "alpha", "bravo", "charlie")
	mustStartTurn(t, reg, gameID, describer)
	mustGotIt(t, reg, gameID, describer)
	host := asHost(t, reg, gameID)
	if _, err := reg.DevJumpToFinished(gameID, host); err != nil {
		t.Fatalf("DevJumpToFinished: %v", err)
	}
	return gameID, host
}

// TestRematchResetsToConfiguration checks a rematch keeps identity, seats, Teams and settings
// and clears everything the next Game must start without.
func TestRematchResetsToConfiguration(t *testing.T) {
	t.Parallel()
	start := time.Date(2026, 11, 30, 20, 0, 0, 0, time.UTC)
	clock := start
	reg := NewRegistry(WithClock(func() time.Time { return clock }))
	gameID, host := reachFinished(t, reg)

	before := *reg.Get(gameID)
	assignments := map[string]string{}
	for _, player := range before.Players {
		assignments[player.ID] = player.TeamID
	}

	clock = start.Add(20 * time.Minute)
	seq, err := reg.Rematch(gameID, host)
	if err != nil {
		t.Fatalf("Rematch: %v", err)
	}
	game := reg.Get(gameID)

	if game.Stage != domain.StageConfiguration {
		t.Fatalf("stage = %v, want configuration", game.Stage)
	}
	assertRematchKept(t, &before, game, assignments)
	if seq <= before.EventSeq || game.EventSeq != seq || game.CanvasGen <= before.CanvasGen {
		t.Fatalf("seq %d / canvasGen %d, want past %d / %d",
			seq, game.CanvasGen, before.EventSeq, before.CanvasGen)
	}
	if !game.CreatedAt.Equal(clock) || !game.FinishedAt.IsZero() {
		t.Fatalf("createdAt = %v finishedAt = %v, want the pre-Play clock restarted at %v",
			game.CreatedAt, game.FinishedAt, clock)
	}
	assertRematchCleared(t, game)
}

// assertRematchKept checks the identity, roster and lobby settings survived the rematch.
func assertRematchKept(t *testing.T, before, game *domain.Game, assignments map[string]string) {
	t.Helper()
	if game.JoinCode != before.JoinCode || game.HostID != before.HostID {
		t.Fatalf("join code / host changed: %q/%q, want %q/%q",
			game.JoinCode, game.HostID, before.JoinCode, before.HostID)
	}
	if len(game.Players) != len(before.Players) || len(game.Teams) != len(before.Teams) {
		t.Fatalf("roster changed: %d players / %d teams, want %d / %d",
			len(game.Players), len(game.Teams), len(before.Players), len(before.Teams))
	}
	for _, player := range game.Players {
		if player.TeamID != assignments[player.ID] {
			t.Fatalf("player %s team = %q, want %q kept", player.ID, player.TeamID, assignments[player.ID])
		}
	}
	if settingsWire(game) != settingsWire(before) {
		t.Fatalf("settings = %+v, want %+v kept", settingsWire(game), settingsWire(before))
	}
}

// assertRematchCleared checks no Entry, Score, Play pointer or fun stat survived the rematch.
func assertRematchCleared(t *testing.T, game *domain.Game) {
	t.Helper()
	leftovers := map[string]int{
		"round":         game.Round,
		"scores":        len(game.Scores),
		"roundScores":   len(game.RoundScores),
		"sealedEntries": len(game.SealedEntries),
		"hat":           len(game.Hat),
		"submissions":   len(game.Submissions),
		"teamOrder":     len(game.TeamOrder),
		"describer":     len(game.DescriberID),
	}
	for field, n := range leftovers {
		if n != 0 {
			t.Errorf("%s = %d after rematch, want empty", field, n)
		}
	}
	if stats := game.BuildStats(); stats != nil {
		t.Fatalf("stats = %+v, want fresh telemetry", stats)
	}
}

// TestRematchPlaysAgain locks the roster straight after a rematch: the kept Teams are ready.
func TestRematchPlaysAgain(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, host := reachFinished(t, reg)
	if _, err := reg.Rematch(gameID, host); err != nil {
		t.Fatalf("Rematch: %v", err)
	}
	lockRosterOK(t, reg, gameID)
	if reg.Get(gameID).Stage != domain.StageSubmission {
		t.Fatalf("stage = %v, want submission", reg.Get(gameID).Stage)
	}
}

// TestRematchGuards rejects a rematch outside Finished and from anyone but the Host.
func TestRematchGuards(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	gameID, _, _, _ := reachPlay(t, reg, "alpha") //nolint:dogsled // game id only
	host := asHost(t, reg, gameID)

	_, err := reg.Rematch(gameID, host)
	assertCommandError(t, err, "WRONG_STAGE")

	finishedID, finishedHost := reachFinished(t, reg)
	var guest string
	for _, player := range reg.Get(finishedID).Players {
		if player.ID != finishedHost {
			guest = player.ID
			break
		}
	}
	_, err = reg.Rematch(finishedID, guest)
	assertCommandError(t, err, "NOT_HOST")
}
