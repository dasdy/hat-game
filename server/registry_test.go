package main

import (
	"strings"
	"testing"
	"time"
)

func TestRegistryCreateAssignsUniqueIDsAndCodes(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()

	const wantGames = 200
	seenIDs := map[string]bool{}
	seenCodes := map[string]bool{}
	for range wantGames {
		game := reg.Create()
		if game.ID == "" || game.JoinCode == "" {
			t.Fatalf("created game missing id/join code: %+v", game)
		}
		if game.Stage != StageConfiguration {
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
	game := reg.Create()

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

func TestRegistrySnapshotIsACopy(t *testing.T) {
	t.Parallel()
	reg := NewRegistry()
	game := reg.Create()

	snap := reg.Snapshot()
	if len(snap) != 1 {
		t.Fatalf("snapshot len = %d, want 1", len(snap))
	}
	// Mutating the snapshot must not touch the stored game.
	snap[0].Stage = StageFinished
	if reg.Get(game.ID).Stage != StageConfiguration {
		t.Fatalf("snapshot mutation leaked into registry")
	}
}

func TestStageString(t *testing.T) {
	t.Parallel()
	cases := map[Stage]string{
		StageConfiguration: stageConfiguration,
		StageSubmission:    stageSubmission,
		StagePlay:          stagePlay,
		StageFinished:      stageFinished,
		Stage(99):          stageUnknown,
	}
	for stage, want := range cases {
		if got := stage.String(); got != want {
			t.Fatalf("Stage(%d).String() = %q, want %q", stage, got, want)
		}
	}
}

func TestRecordProgressBumpsClock(t *testing.T) {
	t.Parallel()
	created := time.Date(2026, 6, 24, 12, 0, 0, 0, time.UTC)
	reg := withClock(created)
	game := reg.Create()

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
	game := reg.Create()

	// Lookup is case-insensitive and trims surrounding whitespace.
	if id, ok := reg.GetByJoinCode("  " + strings.ToLower(game.JoinCode) + " "); !ok || id != game.ID {
		t.Fatalf("GetByJoinCode = (%q, %v), want (%q, true)", id, ok, game.ID)
	}
	if id, ok := reg.GetByJoinCode("ZZZZZ"); ok || id != "" {
		t.Fatalf("GetByJoinCode(unknown) = (%q, %v), want (\"\", false)", id, ok)
	}
}
