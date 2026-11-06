package registry

import (
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

func TestRegistryCreateAssignsUniqueIDsAndCodes(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()

	const wantGames = 200
	seenIDs := map[string]bool{}
	seenCodes := map[string]bool{}
	for range wantGames {
		game := mustCreate(t, reg)
		if game.ID == "" || game.JoinCode == "" {
			t.Fatalf("created game missing id/join code: %+v", game)
		}
		if game.Stage != domain.StageConfiguration {
			t.Fatalf("new game stage = %v, want configuration", game.Stage)
		}
		if seenIDs[game.ID] {
			t.Fatalf("duplicate id %q", game.ID)
		}
		if seenCodes[game.JoinCode] {
			t.Fatalf("duplicate join code %q", game.JoinCode)
		}
		seenIDs[game.ID] = true
		seenCodes[game.JoinCode] = true
	}

	if reg.Len() != wantGames {
		t.Fatalf("registry len = %d, want %d", reg.Len(), wantGames)
	}
}

func TestRegistryGetAndDelete(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)

	if got := reg.Get(game.ID); got == nil || got.ID != game.ID {
		t.Fatalf("Get(%q) = %v, want the created game", game.ID, got)
	}
	if got := reg.Get("nope"); got != nil {
		t.Fatalf("Get(unknown) = %v, want nil", got)
	}

	reg.Delete(game.ID)
	if got := reg.Get(game.ID); got != nil {
		t.Fatalf("Get after delete = %v, want nil", got)
	}
	reg.Delete(game.ID) // second delete is a no-op
}

func TestDeleteIfConditional(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)

	if deleted := reg.DeleteIf(game.ID, func(*domain.Game) bool { return false }); deleted {
		t.Fatal("DeleteIf must not delete when the predicate is false")
	}
	if reg.Get(game.ID) == nil {
		t.Fatal("game vanished after rejected DeleteIf")
	}

	if deleted := reg.DeleteIf(game.ID, func(*domain.Game) bool { return true }); !deleted {
		t.Fatal("DeleteIf must delete when the predicate is true")
	}
	if reg.Get(game.ID) != nil {
		t.Fatal("game survived after accepted DeleteIf")
	}
	if deleted := reg.DeleteIf(game.ID, func(*domain.Game) bool { return true }); deleted {
		t.Fatal("DeleteIf on a missing game must return false")
	}
}

func TestRegistrySnapshotIsACopy(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)

	snap := reg.Snapshot()
	if len(snap) != 1 {
		t.Fatalf("snapshot len = %d, want 1", len(snap))
	}
	// Mutating the snapshot must not touch the stored game.
	snap[0].Stage = domain.StageFinished
	if reg.Get(game.ID).Stage != domain.StageConfiguration {
		t.Fatalf("snapshot mutation leaked into registry")
	}
}

func TestRecordProgressBumpsClock(t *testing.T) {
	t.Parallel()
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(created)
	game := mustCreate(t, reg)

	// Advance the clock, then record progress and confirm the no-progress clock moved.
	later := created.Add(3 * time.Minute)
	reg.now = func() time.Time { return later }
	if !reg.RecordProgress(game.ID) {
		t.Fatalf("RecordProgress reported a missing game")
	}
	if got := reg.Get(game.ID).LastProgressAt; !got.Equal(later) {
		t.Fatalf("LastProgressAt = %v, want %v", got, later)
	}
}

func TestRecordProgressUnknownGame(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	if reg.RecordProgress("does-not-exist") {
		t.Fatalf("RecordProgress on unknown game returned true")
	}
}

func TestGetByJoinCode(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)

	// Lookup is case-insensitive and trims surrounding whitespace.
	if id, ok := reg.GetByJoinCode("  " + strings.ToLower(game.JoinCode) + " "); !ok || id != game.ID {
		t.Fatalf("GetByJoinCode = (%q, %v), want (%q, true)", id, ok, game.ID)
	}
	if id, ok := reg.GetByJoinCode("ZZZZZ"); ok || id != "" {
		t.Fatalf("GetByJoinCode(unknown) = (%q, %v), want (\"\", false)", id, ok)
	}
}

func TestGetByJoinCodeRemovedOnDelete(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := mustCreate(t, reg)
	code := game.JoinCode

	reg.Delete(game.ID)
	if id, ok := reg.GetByJoinCode(code); ok || id != "" {
		t.Fatalf("GetByJoinCode after delete = (%q, %v), want (\"\", false)", id, ok)
	}
}

func TestRegistryCreateRejectsInvalidParams(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	_, err := reg.Create(domain.GameParams{TurnDurations: domain.TurnDurations{500 * time.Millisecond}})
	var cmdErr domain.CommandError
	if !errors.As(err, &cmdErr) || cmdErr.Code != domain.SettingsBoundsCode {
		t.Fatalf("Create invalid params = %v, want %s", err, domain.SettingsBoundsCode)
	}
	if reg.Len() != 0 {
		t.Fatalf("Len after rejected Create = %d, want 0", reg.Len())
	}
}

func TestRegistryConcurrentReads(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	games := make([]*domain.Game, 20)
	for i := range games {
		games[i] = mustCreate(t, reg)
	}

	const readers = 32
	var waitGroup sync.WaitGroup
	waitGroup.Add(readers)
	for range readers {
		go func() {
			defer waitGroup.Done()
			for range 200 {
				assertRegistryReads(t, reg, games)
			}
		}()
	}
	waitGroup.Wait()
}

func assertRegistryReads(t *testing.T, reg *Registry, games []*domain.Game) {
	t.Helper()
	for _, game := range games {
		if got := reg.Get(game.ID); got == nil || got.ID != game.ID {
			t.Errorf("Get(%q) = %v, want game %q", game.ID, got, game.ID)
		}
		if _, ok := reg.GetByJoinCode(game.JoinCode); !ok {
			t.Errorf("GetByJoinCode(%q) = false, want true", game.JoinCode)
		}
		if _, _, ok := reg.ScopedSnapshot(game.ID, ""); !ok {
			t.Errorf("ScopedSnapshot(%q) = false, want true", game.ID)
		}
		if _, ok := reg.ScopeOf(game.ID); !ok {
			t.Errorf("ScopeOf(%q) = false, want true", game.ID)
		}
	}
	if reg.Len() != len(games) {
		t.Errorf("Len() = %d, want %d", reg.Len(), len(games))
	}
	if snap := reg.Snapshot(); len(snap) != len(games) {
		t.Errorf("Snapshot len = %d, want %d", len(snap), len(games))
	}
}

func TestRegistryConcurrentReadWrite(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	seed := mustCreate(t, reg)

	const (
		readers    = 16
		writers    = 8
		iterations = 100
	)

	var waitGroup sync.WaitGroup
	waitGroup.Add(readers + writers)

	for range readers {
		go func() {
			defer waitGroup.Done()
			for range iterations {
				reg.Get(seed.ID)
				reg.GetByJoinCode(seed.JoinCode)
				reg.Len()
				reg.Snapshot()
				reg.ScopedSnapshot(seed.ID, "")
				reg.ScopeOf(seed.ID)
			}
		}()
	}

	for range writers {
		go func() {
			defer waitGroup.Done()
			for range iterations {
				game := mustCreate(t, reg)
				reg.RecordProgress(game.ID)
				if reg.Get(game.ID) == nil {
					t.Errorf("Get after Create returned nil for %q", game.ID)
				}
				reg.Delete(game.ID)
			}
		}()
	}

	waitGroup.Wait()

	if reg.Get(seed.ID) == nil {
		t.Fatal("seed game was deleted")
	}
	if got := reg.Len(); got < 1 {
		t.Fatalf("Len() = %d, want at least 1", got)
	}
}
