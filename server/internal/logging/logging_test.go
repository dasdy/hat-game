package logging_test

import (
	"bytes"
	"log/slog"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/dasdy/hat-game/server/internal/logging"
	"github.com/dasdy/hat-game/server/internal/testutil"
)

// testLoggerMu serializes the tests that swap the package logger.
var testLoggerMu sync.Mutex

func TestMain(m *testing.M) {
	logging.Init()
	os.Exit(m.Run())
}

func TestParseLevel(t *testing.T) {
	t.Parallel()
	tests := []struct {
		raw  string
		want slog.Level
	}{
		{"debug", slog.LevelDebug},
		{"DEBUG", slog.LevelDebug},
		{"info", slog.LevelInfo},
		{"", slog.LevelInfo},
		{"warn", slog.LevelWarn},
		{"error", slog.LevelError},
		{"unknown", slog.LevelInfo},
	}
	for _, tc := range tests {
		if got := logging.ParseLevel(tc.raw); got != tc.want {
			t.Errorf("logging.ParseLevel(%q) = %v, want %v", tc.raw, got, tc.want)
		}
	}
}

func TestParseFormat(t *testing.T) {
	t.Parallel()
	tests := []struct {
		raw  string
		want string
	}{
		{"json", logging.FormatJSON},
		{"JSON", logging.FormatJSON},
		{"text", "text"},
		{"", "text"},
		{"unknown", "text"},
	}
	for _, tc := range tests {
		if got := logging.ParseFormat(tc.raw); got != tc.want {
			t.Errorf("logging.ParseFormat(%q) = %q, want %q", tc.raw, got, tc.want)
		}
	}
}

// TestSetLogger swaps the package logger; it must not run parallel with other tests.
//
//nolint:paralleltest // serializes on testLoggerMu while swapping the package logger
func TestSetLogger(t *testing.T) {
	testLoggerMu.Lock()
	var buf bytes.Buffer
	prev := logging.Current()
	logging.SetLogger(slog.New(slog.NewTextHandler(&buf, &slog.HandlerOptions{Level: slog.LevelInfo})))
	t.Cleanup(func() {
		logging.SetLogger(prev)
		testLoggerMu.Unlock()
	})

	logging.WithGame("game-1").Info("test message", "key", "value")
	if buf.Len() == 0 {
		t.Fatal("expected log output in buffer")
	}
}

//nolint:paralleltest // captures the package logger; parallel runs race on the global
func TestPenaltyApplied(t *testing.T) {
	buf, restore := testutil.LogBuffer(t)
	defer restore()

	logging.PenaltyApplied("g1", "p1", "continue", 3, 1)
	got := buf.String()
	for _, want := range []string{
		"penalty applied",
		"game_id=g1",
		"player_id=p1",
		"boundary=continue",
		"hat_size=3",
		"penalty_hold_size=1",
	} {
		if !strings.Contains(got, want) {
			t.Fatalf("PenaltyApplied log = %q, want %q", got, want)
		}
	}
}

//nolint:paralleltest // captures the package logger; parallel runs race on the global
func TestReapSweep(t *testing.T) {
	buf, restore := testutil.LogBuffer(t)
	defer restore()

	logging.ReapSweep(2)
	got := buf.String()
	if !strings.Contains(got, "reaper sweep") || !strings.Contains(got, "reaped=2") {
		t.Fatalf("ReapSweep log = %q, want reaper sweep reaped=2", got)
	}
}
