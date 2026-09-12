package domain

import "testing"

// The wire spellings are unexported -- Stage.String() is the only way out of the package -- so
// the mapping is asserted here rather than from the store above (ADR 0013 phase 2).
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

func TestGotItBoundaryString(t *testing.T) {
	t.Parallel()
	cases := map[GotItBoundary]string{
		GotItContinue:     "continue",
		GotItTurnEnded:    "turn_ended",
		GotItRoundEnded:   "round_ended",
		GotItRoundCarry:   "round_carry",
		GotItFinished:     "finished",
		GotItEnterRecap:   "enter_recap",
		GotItBoundary(99): "unknown",
	}
	for boundary, want := range cases {
		if got := boundary.String(); got != want {
			t.Fatalf("GotItBoundary(%d).String() = %q, want %q", boundary, got, want)
		}
	}
}
