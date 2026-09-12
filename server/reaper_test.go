package main

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/internal/testutil"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
)

// newReaperAt returns a reaper whose clock is pinned to now.
func newReaperAt(r *registry.Registry, now time.Time) *Reaper {
	rp := NewReaper(r)
	rp.now = func() time.Time { return now }
	return rp
}

//nolint:paralleltest // captures the package logger; parallel runs race on the global
func TestReaperReapsPrePlayPastTTL(t *testing.T) {
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(created)
	game := testutil.MustCreate(t, reg) // stays in Configuration

	// One second before the deadline: survives.
	rpEarly := newReaperAt(reg, created.Add(preplayTTL))
	if n := rpEarly.sweep(); n != 0 {
		t.Fatalf("reaped %d at the deadline, want 0", n)
	}
	if reg.Get(game.ID) == nil {
		t.Fatalf("pre-play game reaped too early")
	}

	// Past the deadline: reaped.
	buf, restore := testutil.LogBuffer(t)
	defer restore()
	rpLate := newReaperAt(reg, created.Add(preplayTTL+time.Second))
	if n := rpLate.sweep(); n != 1 {
		t.Fatalf("reaped %d past pre-play TTL, want 1", n)
	}
	if !strings.Contains(buf.String(), "game reaped") || !strings.Contains(buf.String(), "preplay_expired") {
		t.Fatalf("reap log = %q, want preplay_expired game reaped", buf.String())
	}
	if reg.Get(game.ID) != nil {
		t.Fatalf("pre-play game past TTL was not reaped")
	}
}

//nolint:paralleltest // captures the package logger; parallel runs race on the global
func TestReaperReapsInPlayNoProgress(t *testing.T) {
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(created)
	game := testutil.MustCreate(t, reg)
	// Move it into Play with progress recorded well after the pre-play window, so we know
	// only the no-progress rule can reap it.
	progress := created.Add(time.Hour)
	stored := reg.Get(game.ID)
	stored.Stage = domain.StagePlay
	stored.LastProgressAt = progress

	// Recent progress: survives even though it is long past the pre-play TTL.
	rpFresh := newReaperAt(reg, progress.Add(noProgressTTL))
	if n := rpFresh.sweep(); n != 0 {
		t.Fatalf("reaped %d in-play with recent progress, want 0", n)
	}
	if reg.Get(game.ID) == nil {
		t.Fatalf("in-play game with recent progress was reaped")
	}

	// No progress past the TTL: reaped.
	buf, restore := testutil.LogBuffer(t)
	defer restore()
	rpStale := newReaperAt(reg, progress.Add(noProgressTTL+time.Second))
	if n := rpStale.sweep(); n != 1 {
		t.Fatalf("reaped %d in-play past no-progress TTL, want 1", n)
	}
	if !strings.Contains(buf.String(), "game reaped") || !strings.Contains(buf.String(), "no_progress") {
		t.Fatalf("reap log = %q, want no_progress game reaped", buf.String())
	}
	if reg.Get(game.ID) != nil {
		t.Fatalf("stalled in-play game was not reaped")
	}
}

func TestReaperOnReapFiresForReapedGame(t *testing.T) {
	t.Parallel()
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(created)
	game := testutil.MustCreate(t, reg) // stays in Configuration, will trip the pre-play cap

	var reaped []string
	rp := newReaperAt(reg, created.Add(preplayTTL+time.Second))
	rp.OnReap(func(g domain.Game) { reaped = append(reaped, g.ID) })

	if n := rp.sweep(); n != 1 {
		t.Fatalf("reaped %d, want 1", n)
	}
	if len(reaped) != 1 || reaped[0] != game.ID {
		t.Fatalf("onReap got %v, want [%s]", reaped, game.ID)
	}
}

func TestReaperLeavesFinishedWithinTTL(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)

	fresh := testutil.MustCreate(t, reg)

	sweepAt := now.Add(preplayTTL + time.Minute)

	old := testutil.MustCreate(t, reg)
	stored := reg.Get(old.ID)
	stored.Stage = domain.StageFinished
	// Finished recently enough to still be within finishedTTL at sweep time (independent of
	// how preplayTTL compares to finishedTTL).
	stored.FinishedAt = sweepAt.Add(-finishedTTL + time.Minute)

	rp := newReaperAt(reg, sweepAt)
	if n := rp.sweep(); n != 1 {
		// only `fresh` (still in Configuration, now way past pre-play TTL) should go.
		t.Fatalf("reaped %d, want 1 (the stale pre-play game)", n)
	}
	if reg.Get(fresh.ID) != nil {
		t.Fatalf("stale pre-play game should have been reaped")
	}
	if reg.Get(old.ID) == nil {
		t.Fatalf("finished game within TTL should not be reaped")
	}
}

//nolint:paralleltest // captures the package logger; parallel runs race on the global
func TestReaperReapsFinishedPastTTL(t *testing.T) {
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)
	game := testutil.MustCreate(t, reg)
	stored := reg.Get(game.ID)
	stored.Stage = domain.StageFinished
	stored.FinishedAt = now

	// One second before the deadline: survives.
	rpEarly := newReaperAt(reg, now.Add(finishedTTL))
	if n := rpEarly.sweep(); n != 0 {
		t.Fatalf("reaped %d at finished TTL, want 0", n)
	}
	if reg.Get(game.ID) == nil {
		t.Fatalf("finished game reaped too early")
	}

	// Past the deadline: reaped, and onReap still fires so the hub can close leftover sockets.
	buf, restore := testutil.LogBuffer(t)
	defer restore()
	var reaped []string
	rpLate := newReaperAt(reg, now.Add(finishedTTL+time.Second))
	rpLate.OnReap(func(g domain.Game) { reaped = append(reaped, g.ID) })
	if n := rpLate.sweep(); n != 1 {
		t.Fatalf("reaped %d past finished TTL, want 1", n)
	}
	if !strings.Contains(buf.String(), "game reaped") || !strings.Contains(buf.String(), "finished_expired") {
		t.Fatalf("reap log = %q, want finished_expired game reaped", buf.String())
	}
	if reg.Get(game.ID) != nil {
		t.Fatalf("finished game past TTL was not reaped")
	}
	if len(reaped) != 1 || reaped[0] != game.ID {
		t.Fatalf("onReap got %v, want [%s] (close sockets even for finished TTL)", reaped, game.ID)
	}
}

func TestReaperManyFinishedGamesDoNotGrowRegistry(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)
	const count = 50
	for range count {
		g := testutil.MustCreate(t, reg)
		stored := reg.Get(g.ID)
		stored.Stage = domain.StageFinished
		stored.FinishedAt = now
	}
	if reg.Len() != count {
		t.Fatalf("Len = %d, want %d finished games", reg.Len(), count)
	}

	rp := newReaperAt(reg, now.Add(finishedTTL+time.Second))
	if n := rp.sweep(); n != count {
		t.Fatalf("reaped %d finished games, want %d", n, count)
	}
	if reg.Len() != 0 {
		t.Fatalf("Len = %d after finished reap, want 0", reg.Len())
	}
}

type reaperProgressBump func(
	t *testing.T,
	reg *registry.Registry,
	clock *testutil.MovingClock,
	gameID string,
	players []registry.JoinResult,
	playStart time.Time,
) time.Time

type reaperProgressCase struct {
	name           string
	checkPlayStart bool
	reapWhenStale  bool
	bump           reaperProgressBump
}

func TestReaperPlayProgressResetsClock(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	cases := []reaperProgressCase{
		{
			name:           "StartTurn",
			checkPlayStart: true,
			reapWhenStale:  true,
			bump:           bumpReaperProgressOnStartTurn,
		},
		{name: "GotIt", bump: bumpReaperProgressOnGotIt},
		{name: "TurnEnd", bump: bumpReaperProgressOnTurnEnd},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			t.Parallel()
			runReaperPlayProgressCase(t, now, testCase)
		})
	}
}

func bumpReaperProgressOnStartTurn(
	t *testing.T,
	reg *registry.Registry,
	clock *testutil.MovingClock,
	gameID string,
	players []registry.JoinResult,
	playStart time.Time,
) time.Time {
	t.Helper()
	turnStart := playStart.Add(4 * time.Minute)
	clock.Set(turnStart)
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	return turnStart
}

func bumpReaperProgressOnGotIt(
	t *testing.T,
	reg *registry.Registry,
	clock *testutil.MovingClock,
	gameID string,
	players []registry.JoinResult,
	_ time.Time,
) time.Time {
	t.Helper()
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	guessedAt := time.Date(2026, 6, 24, 12, 0, 30, 0, time.UTC)
	clock.Set(guessedAt)
	if _, err := reg.GotIt(gameID, players[0].Player.ID, ""); err != nil {
		t.Fatalf("GotIt: %v", err)
	}
	return guessedAt
}

func bumpReaperProgressOnTurnEnd(
	t *testing.T,
	reg *registry.Registry,
	clock *testutil.MovingClock,
	gameID string,
	players []registry.JoinResult,
	_ time.Time,
) time.Time {
	t.Helper()
	if _, err := reg.StartTurn(gameID, players[0].Player.ID); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	endedAt := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC).Add(domain.DefaultTurnDuration + time.Second)
	clock.Set(endedAt)
	if got := reg.ExpireTurns(endedAt); len(got) != 1 {
		t.Fatalf("ExpireTurns = %d transitions, want 1", len(got))
	}
	return endedAt
}

func runReaperPlayProgressCase(t *testing.T, now time.Time, testCase reaperProgressCase) {
	t.Helper()
	reg, clock := testutil.WithMovingClock(now)
	gameID, players, _, _ := testutil.ReachPlay(t, reg, "Marie Curie", "Rubber duck")
	playStart := reg.Get(gameID).LastProgressAt

	if testCase.checkPlayStart {
		clock.Set(playStart.Add(noProgressTTL - time.Second))
		if n := newReaperAt(reg, clock.Now()).sweep(); n != 0 {
			t.Fatalf("reaped %d with recent play progress, want 0", n)
		}
		if reg.Get(gameID) == nil {
			t.Fatalf("in-play game with recent progress was reaped")
		}
	}

	progressAt := testCase.bump(t, reg, clock, gameID, players, playStart)
	if got := reg.Get(gameID).LastProgressAt; !got.Equal(progressAt) {
		t.Fatalf("LastProgressAt after %s = %v, want %v", testCase.name, got, progressAt)
	}

	check := progressAt.Add(noProgressTTL - time.Second)
	clock.Set(check)
	if n := newReaperAt(reg, clock.Now()).sweep(); n != 0 {
		t.Fatalf("reaped %d with recent %s progress, want 0", n, testCase.name)
	}
	if reg.Get(gameID) == nil {
		t.Fatalf("in-play game with recent %s progress was reaped", testCase.name)
	}

	if !testCase.reapWhenStale {
		return
	}
	stale := progressAt.Add(noProgressTTL + time.Second)
	clock.Set(stale)
	if n := newReaperAt(reg, stale).sweep(); n != 1 {
		t.Fatalf("reaped %d past no-progress TTL after %s, want 1", n, testCase.name)
	}
	if reg.Get(gameID) != nil {
		t.Fatalf("stalled in-play game was not reaped")
	}
}

// A stale snapshot may look expired while a concurrent command bumps progress. DeleteIf must
// re-check under the write lock so that Game survives.
func TestReaperKeepsGameWhenProgressArrivesBetweenSnapshotAndDelete(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg, clock := testutil.WithMovingClock(now)
	gameID, players, teamA, teamB := testutil.ReachPlay(t, reg, "Marie Curie")
	_ = players
	_ = teamA
	_ = teamB
	progress := now
	reg.Get(gameID).LastProgressAt = progress

	staleNow := progress.Add(noProgressTTL + time.Second)
	reaperUnderTest := newReaperAt(reg, staleNow)
	snap := reg.Snapshot()
	if len(snap) != 1 {
		t.Fatalf("snapshot len = %d, want 1", len(snap))
	}
	if _, _, ok := reaperUnderTest.expired(snap[0], staleNow); !ok {
		t.Fatal("stale snapshot should look expired")
	}

	clock.Set(staleNow)
	reaperUnderTest.afterExpireDecision = func(id string) {
		if id == gameID {
			reg.RecordProgress(gameID)
		}
	}
	if n := reaperUnderTest.sweep(); n != 0 {
		t.Fatalf("sweep deleted %d despite progress injected after the snapshot, want 0", n)
	}
	if reg.Get(gameID) == nil {
		t.Fatal("game was deleted despite fresh progress")
	}

	reaperUnderTest.afterExpireDecision = nil
	reg.Get(gameID).LastProgressAt = progress
	if n := reaperUnderTest.sweep(); n != 1 {
		t.Fatalf("reaped %d for a truly stale game, want 1", n)
	}
}

func TestReaperKeepsGameWhenStartPlayArrivesBetweenSnapshotAndDelete(t *testing.T) {
	t.Parallel()
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg, clock := testutil.WithMovingClock(created)
	game := testutil.MustCreate(t, reg)
	players := testutil.JoinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	testutil.AssignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
	testutil.LockRosterOK(t, reg, game.ID)
	if _, err := reg.SubmitEntry(game.ID, players[0].Player.ID, "Marie Curie"); err != nil {
		t.Fatalf("SubmitEntry: %v", err)
	}

	staleNow := created.Add(preplayTTL + time.Second)
	reaper := newReaperAt(reg, staleNow)
	reaper.afterExpireDecision = func(id string) {
		// StartPlay stamps LastProgressAt from the registry clock. Advance that clock to the
		// sweep instant so the Play-stage re-check sees fresh progress — production wall time
		// is already past the snapshot `now` captured at the start of sweep.
		clock.Set(staleNow)
		if _, err := reg.StartPlay(id, testutil.AsHost(t, reg, id)); err != nil {
			t.Errorf("StartPlay in reap window: %v", err)
		}
	}
	if n := reaper.sweep(); n != 0 {
		t.Fatalf("sweep deleted %d after StartPlay, want 0", n)
	}
	stored := reg.Get(game.ID)
	if stored == nil {
		t.Fatal("game was reaped despite StartPlay")
	}
	if stored.Stage != domain.StagePlay {
		t.Fatalf("Stage = %v, want Play", stored.Stage)
	}
}

func assertHeldTurnUnchanged(
	t *testing.T, reg *registry.Registry, gameID string, beforeTeam int, beforeDescriber string,
) {
	t.Helper()
	stored := reg.Get(gameID)
	if stored.ActiveTeamIdx != beforeTeam || stored.DescriberID != beforeDescriber {
		t.Fatalf("rotation changed on held Turn: team %d→%d describer %q→%q",
			beforeTeam, stored.ActiveTeamIdx, beforeDescriber, stored.DescriberID)
	}
	if stored.Stage != domain.StagePlay || stored.InTurnProgress() {
		t.Fatalf("held Turn = stage %v phase %v, want play awaiting Start", stored.Stage, stored.Phase)
	}
}

func TestReaperOnHostChangedFiresOnGraceSweep(t *testing.T) {
	t.Parallel()
	dropped := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(dropped)
	game := testutil.MustCreate(t, reg)
	host, _ := reg.Join(game.ID, "Mara", "", "")
	guest, _ := reg.Join(game.ID, "Theo", "", "")
	reg.Disconnect(game.ID, host.Player.ID)

	var changes []registry.HostChange
	rp := newReaperAt(reg, dropped.Add(registry.GraceWindow+time.Second))
	rp.OnHostChanged(func(change registry.HostChange) { changes = append(changes, change) })

	if n := rp.sweep(); n != 0 {
		t.Fatalf("reaped %d during grace sweep, want 0", n)
	}
	if len(changes) != 1 || changes[0].GameID != game.ID || changes[0].HostID != guest.Player.ID {
		t.Fatalf("onHostChanged = %v, want host -> %q", changes, guest.Player.ID)
	}
}

func TestReaperRunStopsOnCancel(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	reaper := NewReaper(reg)
	reaper.interval = time.Millisecond

	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		reaper.Run(ctx)
		close(done)
	}()

	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("reaper did not stop after context cancel")
	}
}

func TestHeldTurnWaitsUntilReaper(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := testutil.WithClock(now)
	gameID, players, teamA, teamB := testutil.ReachPlay(t, reg, "Marie Curie")
	_ = players
	_ = teamA
	_ = teamB
	stored := reg.Get(gameID)
	if stored.Stage != domain.StagePlay || stored.InTurnProgress() {
		t.Fatalf("opening Turn = stage %v phase %v, want play awaiting Start", stored.Stage, stored.Phase)
	}
	beforeTeam := stored.ActiveTeamIdx
	beforeDescriber := stored.DescriberID
	playStart := stored.LastProgressAt

	// Held Turns do not auto-skip: server clocks cannot advance a Turn nobody started.
	far := now.Add(24 * time.Hour)
	if got := reg.ExpireTurns(far); len(got) != 0 {
		t.Fatalf("ExpireTurns on held Turn = %d, want 0", len(got))
	}
	if got := reg.AdvanceIntermissions(far); len(got) != 0 {
		t.Fatalf("AdvanceIntermissions on held Turn = %d, want 0", len(got))
	}
	assertHeldTurnUnchanged(t, reg, gameID, beforeTeam, beforeDescriber)

	// The no-progress reaper is the only backstop.
	stale := playStart.Add(noProgressTTL + time.Second)
	if n := newReaperAt(reg, stale).sweep(); n != 1 {
		t.Fatalf("reaped %d stalled held Turn, want 1", n)
	}
	if reg.Get(gameID) != nil {
		t.Fatalf("held Turn past no-progress TTL was not reaped")
	}
}
