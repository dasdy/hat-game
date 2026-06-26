package main

import (
	"testing"
	"time"
)

func TestHandoffSafe(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name string
		game *Game
		want bool
	}{
		{"configuration", &Game{Stage: StageConfiguration}, true},
		{"submission", &Game{Stage: StageSubmission}, true},
		{"play awaiting start", &Game{Stage: StagePlay, TurnActive: false}, true},
		{"play mid turn", &Game{Stage: StagePlay, TurnActive: true}, false},
		{"play intermission", &Game{Stage: StagePlay, IntermissionUntil: mustTime("2020-01-02T00:00:00Z")}, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			if got := handoffSafe(tc.game); got != tc.want {
				t.Fatalf("handoffSafe() = %v, want %v", got, tc.want)
			}
		})
	}
}

func mustTime(s string) time.Time {
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		panic(err)
	}
	return t
}
