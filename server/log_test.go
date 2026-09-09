package main

import (
	"bytes"
	"log/slog"
	"os"
	"sync"
	"testing"

	"github.com/dasdy/hat-game/server/internal/logging"
)

func TestMain(m *testing.M) {
	logging.Init()
	os.Exit(m.Run())
}

// testLoggerMu serializes tests that swap the package logger, so parallel tests do not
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
	prev := logging.Current()
	logging.SetLogger(slog.New(slog.NewTextHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	return buf, func() {
		logging.SetLogger(prev)
		testLoggerMu.Unlock()
	}
}
