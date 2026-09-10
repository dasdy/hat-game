// Package logging owns the server's structured log handler and the vocabulary of events the
// server emits. It sits below every other server package so both the domain-facing registry and
// the transport layer can log without importing each other (ADR 0013).
//
// The event helpers take primitives, never domain types: Stage and GotItBoundary are enums in the
// registry package, so accepting them here would make logging import registry while registry
// imports logging. Callers pass the already-rendered String() instead.
package logging

import (
	"log/slog"
	"os"
	"strings"
	"sync"
	"time"
)

var (
	// logger is usable before Init runs. Init reconfigures it from the environment at startup;
	// the default keeps every other entry point -- notably test binaries that never call Init --
	// from dereferencing a nil logger.
	logger   = slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	loggerMu sync.RWMutex
)

const logFormatJSON = "json"

// Init builds the process logger from LOG_LEVEL and LOG_FORMAT.
func Init() {
	level := parseLevel(os.Getenv("LOG_LEVEL"))
	opts := &slog.HandlerOptions{Level: level}
	var handler slog.Handler
	if parseFormat(os.Getenv("LOG_FORMAT")) == logFormatJSON {
		handler = slog.NewJSONHandler(os.Stdout, opts)
	} else {
		handler = slog.NewTextHandler(os.Stdout, opts)
	}
	loggerMu.Lock()
	logger = slog.New(handler)
	loggerMu.Unlock()
}

func parseLevel(raw string) slog.Level {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "debug":
		return slog.LevelDebug
	case "warn":
		return slog.LevelWarn
	case "error":
		return slog.LevelError
	default:
		return slog.LevelInfo
	}
}

func parseFormat(raw string) string {
	if strings.ToLower(strings.TrimSpace(raw)) == logFormatJSON {
		return logFormatJSON
	}
	return "text"
}

// WithGame returns the process logger tagged with a game ID.
func WithGame(gameID string) *slog.Logger {
	return Current().With("game_id", gameID)
}

// SetLogger swaps the package logger; tests use slog.New(slog.NewTextHandler(&buf, …)).
func SetLogger(l *slog.Logger) {
	loggerMu.Lock()
	logger = l
	loggerMu.Unlock()
}

// Current returns the process logger.
func Current() *slog.Logger {
	loggerMu.RLock()
	lg := logger
	loggerMu.RUnlock()
	return lg
}

// StageChange records a Stage transition. from and to are rendered Stage values.
func StageChange(gameID, from, to string) {
	WithGame(gameID).Info("stage changed", "from", from, "to", to)
}

// GameReaped records a reaped Game. stage is a rendered Stage value.
func GameReaped(gameID, reason, stage string, age time.Duration) {
	WithGame(gameID).Info("game reaped",
		"reason", reason,
		"stage", stage,
		"age", age.String(),
	)
}

func ReapSweep(reaped int) {
	Current().Info("reaper sweep", "reaped", reaped)
}

func HostTransfer(gameID, oldHostID, newHostID string) {
	WithGame(gameID).Info("host transfer finalized",
		"old_host_id", oldHostID,
		"new_host_id", newHostID,
	)
}

func TurnExpired(gameID string, round int, teamID string) {
	WithGame(gameID).Info("turn expired", "round", round, "team_id", teamID)
}

func RoundAutoStarted(gameID string, round int) {
	WithGame(gameID).Info("round auto-started", "round", round)
}

func PenaltyReceived(gameID, playerID string, hatSize int, hasEntry bool) {
	WithGame(gameID).Info("penalty command",
		"player_id", playerID,
		"hat_size", hatSize,
		"has_in_hand_entry", hasEntry,
	)
}

// PenaltyApplied records an applied Penalty. boundary is a rendered GotItBoundary value.
func PenaltyApplied(gameID, playerID, boundary string, hatSize, penaltyHoldSize int) {
	WithGame(gameID).Info("penalty applied",
		"player_id", playerID,
		"boundary", boundary,
		"hat_size", hatSize,
		"penalty_hold_size", penaltyHoldSize,
	)
}

func CommandRejected(gameID, playerID, command, errorCode string) {
	attrs := []any{"error_code", errorCode}
	if command != "" {
		attrs = append(attrs, "command", command)
	}
	if playerID != "" {
		attrs = append(attrs, "player_id", playerID)
	}
	lg := Current()
	if gameID != "" {
		lg = WithGame(gameID)
	}
	lg.Warn("command rejected", attrs...)
}

func StrokeTraffic(gameID, direction string, pointCount, payloadBytes int) {
	lg := Current()
	if gameID != "" {
		lg = WithGame(gameID)
	}
	lg.Debug("stroke traffic",
		"direction", direction,
		"points", pointCount,
		"bytes", payloadBytes,
	)
}
