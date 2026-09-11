package registry

import (
	"sync"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

// TestLockRosterRejectedAfterHostTransfer pins guardHost: an in-flight Host command that still
// carries the old Host's actor ID must fail once SweepGrace has moved the title.
func TestLockRosterRejectedAfterHostTransfer(t *testing.T) {
	t.Parallel()
	dropped := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(dropped)
	game := mustCreate(t, reg)
	players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
	oldHost := players[0].Player.ID
	assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)

	reg.Disconnect(game.ID, oldHost)
	changes := reg.SweepGrace(dropped.Add(GraceWindow + time.Second))
	if len(changes) != 1 || changes[0].HostID == oldHost {
		t.Fatalf("SweepGrace = %+v, want host transferred away from %q", changes, oldHost)
	}

	stage, quota, seq, err := reg.LockRoster(game.ID, oldHost)
	_ = stage
	_ = quota
	_ = seq
	assertCommandError(t, err, "NOT_HOST")
	if got := reg.Get(game.ID).Stage; got != domain.StageConfiguration {
		t.Fatalf("Stage = %v after rejected LockRoster, want Configuration", got)
	}

	stage, _, _, err = reg.LockRoster(game.ID, changes[0].HostID)
	if err != nil {
		t.Fatalf("LockRoster as new Host: %v", err)
	}
	if stage != domain.StageSubmission.String() {
		t.Fatalf("stage = %q, want submission", stage)
	}
}

// TestLockRosterConcurrentWithSweepGrace races an old-Host LockRoster against grace transfer.
// The Host actor is re-checked under the registry lock, so a transfer that wins first yields
// NOT_HOST and leaves Configuration; a LockRoster that wins first advances to Submission.
func TestLockRosterConcurrentWithSweepGrace(t *testing.T) {
	t.Parallel()
	for range 50 {
		dropped := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
		reg := withClock(dropped)
		game := mustCreate(t, reg)
		players := joinPlayers(t, reg, game.ID, "Mara", "Theo", "Iris", "Jonas")
		oldHost := players[0].Player.ID
		assignAllToTeams(t, reg, game.ID, game.Teams[0].ID, game.Teams[1].ID, players)
		reg.Disconnect(game.ID, oldHost)

		past := dropped.Add(GraceWindow + time.Second)
		var lockErr error
		var waitGroup sync.WaitGroup
		waitGroup.Add(2)
		go func() {
			defer waitGroup.Done()
			lockStage, lockQuota, lockSeq, err := reg.LockRoster(game.ID, oldHost)
			_ = lockStage
			_ = lockQuota
			_ = lockSeq
			lockErr = err
		}()
		go func() {
			defer waitGroup.Done()
			_ = reg.SweepGrace(past)
		}()
		waitGroup.Wait()

		stored := reg.Get(game.ID)
		if lockErr == nil {
			if stored.Stage != domain.StageSubmission {
				t.Fatalf("LockRoster succeeded but Stage = %v", stored.Stage)
			}
			continue
		}
		assertCommandError(t, lockErr, "NOT_HOST")
		if stored.Stage != domain.StageConfiguration {
			t.Fatalf("rejected LockRoster left Stage = %v, want Configuration", stored.Stage)
		}
		if stored.HostID == oldHost {
			t.Fatal("NOT_HOST without Host transfer")
		}
	}
}

func TestGotItRejectedWithStaleSeatEpoch(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(now)
	gameID, players, _, _ := reachPlay(t, reg, "Marie Curie", "Ada Lovelace")
	describer := players[0].Player.ID
	token := players[0].Token
	if _, err := reg.StartTurn(gameID, describer); err != nil {
		t.Fatalf("StartTurn: %v", err)
	}
	oldEpoch := reg.Get(gameID).PlayerByID(describer).SeatEpoch
	inHand := reg.Get(gameID).CurrentEntry.ID

	reclaim, err := reg.Join(gameID, "Mara", token, "")
	if err != nil {
		t.Fatalf("reclaim: %v", err)
	}
	if reclaim.SeatEpoch == oldEpoch {
		t.Fatal("reclaim must bump SeatEpoch")
	}

	_, err = reg.GotIt(gameID, describer, "", oldEpoch)
	assertCommandError(t, err, "NOT_JOINED")
	if entry := reg.Get(gameID).CurrentEntry; entry == nil || entry.ID != inHand {
		t.Fatal("stale-epoch GotIt must leave the in-hand Entry")
	}

	if _, err := reg.GotIt(gameID, describer, "", reclaim.SeatEpoch); err != nil {
		t.Fatalf("GotIt with live epoch: %v", err)
	}
}
