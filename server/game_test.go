package main

import (
	"testing"
	"time"
)

func TestRegistryCreateAssignsUniqueIDsAndCodes(t *testing.T) {
	r := NewRegistry()

	seenIDs := map[string]bool{}
	seenCodes := map[string]bool{}
	for range 200 {
		g := r.Create()
		if g.ID == "" || g.JoinCode == "" {
			t.Fatalf("created game missing id/join code: %+v", g)
		}
		if g.Stage != StageConfiguration {
			t.Fatalf("new game stage = %v, want configuration", g.Stage)
		}
		if seenIDs[g.ID] {
			t.Fatalf("duplicate id %q", g.ID)
		}
		if seenCodes[g.JoinCode] {
			t.Fatalf("duplicate join code %q", g.JoinCode)
		}
		seenIDs[g.ID] = true
		seenCodes[g.JoinCode] = true
	}

	if r.Len() != 200 {
		t.Fatalf("registry len = %d, want 200", r.Len())
	}
}

func TestRegistryGetAndDelete(t *testing.T) {
	r := NewRegistry()
	g := r.Create()

	if got := r.Get(g.ID); got == nil || got.ID != g.ID {
		t.Fatalf("Get(%q) = %v, want the created game", g.ID, got)
	}
	if got := r.Get("nope"); got != nil {
		t.Fatalf("Get(unknown) = %v, want nil", got)
	}

	r.Delete(g.ID)
	if got := r.Get(g.ID); got != nil {
		t.Fatalf("Get after delete = %v, want nil", got)
	}
	r.Delete(g.ID) // second delete is a no-op
}

func TestRegistrySnapshotIsACopy(t *testing.T) {
	r := NewRegistry()
	g := r.Create()

	snap := r.Snapshot()
	if len(snap) != 1 {
		t.Fatalf("snapshot len = %d, want 1", len(snap))
	}
	// Mutating the snapshot must not touch the stored game.
	snap[0].Stage = StageFinished
	if r.Get(g.ID).Stage != StageConfiguration {
		t.Fatalf("snapshot mutation leaked into registry")
	}
}

func TestStageString(t *testing.T) {
	cases := map[Stage]string{
		StageConfiguration: "configuration",
		StageSubmission:    "submission",
		StagePlay:          "play",
		StageFinished:      "finished",
		Stage(99):          "unknown",
	}
	for stage, want := range cases {
		if got := stage.String(); got != want {
			t.Fatalf("Stage(%d).String() = %q, want %q", stage, got, want)
		}
	}
}

// withClock returns a registry whose creation timestamps use a fixed clock, so tests can
// place games at a precise point in time.
func withClock(now time.Time) *Registry {
	r := NewRegistry()
	r.now = func() time.Time { return now }
	return r
}
