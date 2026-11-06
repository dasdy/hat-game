package testutil

import (
	"bytes"
	"log/slog"
	"os"
	"sync"
	"testing"

	"github.com/dasdy/hat-game/server/internal/logging"
)

// loggerMu serializes tests that swap the package logger, so parallel tests do not race on the
// global and miss log lines in their buffer.
var loggerMu sync.Mutex

// SafeLogBuffer wraps bytes.Buffer for slog handlers: parallel WS tests may still log through
// the swapped package logger while a test reads captured output.
type SafeLogBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

// Write appends to the buffer under its own lock.
func (b *SafeLogBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	n, err := b.buf.Write(p)
	return n, err //nolint:wrapcheck // bytes.Buffer.Write errors are pass-through for io.Writer
}

// String returns everything captured so far.
func (b *SafeLogBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

// LogBuffer swaps the package logger for one writing into a buffer, returning the buffer and a
// restore function the caller must defer. It holds a package-wide lock until restored.
func LogBuffer(t *testing.T) (*SafeLogBuffer, func()) {
	t.Helper()
	loggerMu.Lock()
	buf := &SafeLogBuffer{}
	prev := logging.Current()
	logging.SetLogger(slog.New(slog.NewTextHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	return buf, func() {
		logging.SetLogger(prev)
		loggerMu.Unlock()
	}
}

// InitTestLogging configures the package logger for a test binary's TestMain. It defaults to
// WARN so the INFO lines the server emits on every stage change and reap do not bury a test
// failure; set LOG_LEVEL=debug (or info) to see them when diagnosing a test.
func InitTestLogging() {
	if _, set := os.LookupEnv("LOG_LEVEL"); !set {
		_ = os.Setenv("LOG_LEVEL", "warn")
	}
	logging.Init()
}
