package main

import (
	"bytes"
	"log/slog"
	"os"
	"sync"
	"testing"
)

func TestMain(m *testing.M) {
	initLogger()
	os.Exit(m.Run())
}

func TestParseLogLevel(t *testing.T) {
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
		if got := parseLogLevel(tc.raw); got != tc.want {
			t.Errorf("parseLogLevel(%q) = %v, want %v", tc.raw, got, tc.want)
		}
	}
}

func TestParseLogFormat(t *testing.T) {
	t.Parallel()
	tests := []struct {
		raw  string
		want string
	}{
		{"json", logFormatJSON},
		{"JSON", logFormatJSON},
		{"", "text"},
		{"text", "text"},
	}
	for _, tc := range tests {
		if got := parseLogFormat(tc.raw); got != tc.want {
			t.Errorf("parseLogFormat(%q) = %q, want %q", tc.raw, got, tc.want)
		}
	}
}

// testLoggerMu serializes tests that swap the package logger; parallel tests otherwise
// race on the global and miss log lines in their buffer.
var testLoggerMu sync.Mutex

// safeLogBuffer wraps bytes.Buffer for slog handlers: parallel WS tests may still log
// through the swapped package logger while a test reads captured output.
type safeLogBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *safeLogBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	n, err := b.buf.Write(p)
	return n, err //nolint:wrapcheck // bytes.Buffer.Write errors are pass-through for io.Writer
}

func (b *safeLogBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

func testLogBuffer(t *testing.T) (*safeLogBuffer, func()) {
	t.Helper()
	testLoggerMu.Lock()
	buf := &safeLogBuffer{}
	prev := logger
	setLogger(slog.New(slog.NewTextHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	return buf, func() {
		setLogger(prev)
		testLoggerMu.Unlock()
	}
}

// TestSetLogger swaps the package logger; it must not run parallel with other tests.
//
//nolint:paralleltest // serializes on testLoggerMu while swapping the package logger
func TestSetLogger(t *testing.T) {
	testLoggerMu.Lock()
	var buf bytes.Buffer
	prev := logger
	setLogger(slog.New(slog.NewTextHandler(&buf, &slog.HandlerOptions{Level: slog.LevelInfo})))
	t.Cleanup(func() {
		setLogger(prev)
		testLoggerMu.Unlock()
	})

	withGame("game-1").Info("test message", "key", "value")
	if buf.Len() == 0 {
		t.Fatal("expected log output in buffer")
	}
}
