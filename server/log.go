package main

import (
	"log/slog"
	"os"
	"strings"
	"sync"
	"time"
)

var (
	logger   *slog.Logger
	loggerMu sync.RWMutex
)

const logFormatJSON = "json"

func initLogger() {
	level := parseLogLevel(os.Getenv("LOG_LEVEL"))
	opts := &slog.HandlerOptions{Level: level}
	var handler slog.Handler
	if parseLogFormat(os.Getenv("LOG_FORMAT")) == logFormatJSON {
		handler = slog.NewJSONHandler(os.Stdout, opts)
	} else {
		handler = slog.NewTextHandler(os.Stdout, opts)
	}
	loggerMu.Lock()
	logger = slog.New(handler)
	loggerMu.Unlock()
}

func parseLogLevel(raw string) slog.Level {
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

func parseLogFormat(raw string) string {
	if strings.ToLower(strings.TrimSpace(raw)) == logFormatJSON {
		return logFormatJSON
	}
	return "text"
}

func withGame(gameID string) *slog.Logger {
	loggerMu.RLock()
	lg := logger
	loggerMu.RUnlock()
	return lg.With("game_id", gameID)
}

// setLogger swaps the package logger; tests use slog.New(slog.NewTextHandler(&buf, …)).
func setLogger(l *slog.Logger) {
	loggerMu.Lock()
	logger = l
	loggerMu.Unlock()
}

func logStageChange(gameID string, from, to Stage) {
	withGame(gameID).Info("stage changed", "from", from.String(), "to", to.String())
}

func logGameReaped(gameID, reason string, stage Stage, age time.Duration) {
	withGame(gameID).Info("game reaped",
		"reason", reason,
		"stage", stage.String(),
		"age", age.String(),
	)
}

func logReapSweep(reaped int) {
	currentLogger().Info("reaper sweep", "reaped", reaped)
}

func logHostTransfer(gameID, oldHostID, newHostID string) {
	withGame(gameID).Info("host transfer finalized",
		"old_host_id", oldHostID,
		"new_host_id", newHostID,
	)
}

func logTurnExpired(gameID string, round int, teamID string) {
	withGame(gameID).Info("turn expired", "round", round, "team_id", teamID)
}

func logRoundAutoStarted(gameID string, round int) {
	withGame(gameID).Info("round auto-started", "round", round)
}

func logPenaltyReceived(gameID, playerID string, hatSize int, hasEntry bool) {
	withGame(gameID).Info("penalty command",
		"player_id", playerID,
		"hat_size", hatSize,
		"has_in_hand_entry", hasEntry,
	)
}

func logPenaltyApplied(gameID, playerID string, boundary gotItBoundary, hatSize, penaltyHoldSize int) {
	withGame(gameID).Info("penalty applied",
		"player_id", playerID,
		"boundary", penaltyBoundaryString(boundary),
		"hat_size", hatSize,
		"penalty_hold_size", penaltyHoldSize,
	)
}

func penaltyBoundaryString(b gotItBoundary) string {
	switch b {
	case gotItContinue:
		return "continue"
	case gotItTurnEnded:
		return "turn_ended"
	case gotItRoundEnded:
		return "round_ended"
	case gotItRoundCarry:
		return "round_carry"
	case gotItFinished:
		return "finished"
	case gotItEnterRecap:
		return "enter_recap"
	default:
		return "unknown"
	}
}

func logCommandRejected(gameID, playerID, command, errorCode string) {
	attrs := []any{"error_code", errorCode}
	if command != "" {
		attrs = append(attrs, "command", command)
	}
	if playerID != "" {
		attrs = append(attrs, "player_id", playerID)
	}
	lg := currentLogger()
	if gameID != "" {
		lg = withGame(gameID)
	}
	lg.Warn("command rejected", attrs...)
}

func logStrokeTraffic(gameID, direction string, pointCount, payloadBytes int) {
	lg := currentLogger()
	if gameID != "" {
		lg = withGame(gameID)
	}
	lg.Debug("stroke traffic",
		"direction", direction,
		"points", pointCount,
		"bytes", payloadBytes,
	)
}

func currentLogger() *slog.Logger {
	loggerMu.RLock()
	lg := logger
	loggerMu.RUnlock()
	return lg
}
