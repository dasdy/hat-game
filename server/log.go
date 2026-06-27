package main

import (
	"log/slog"
	"os"
	"strings"
)

var logger *slog.Logger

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
	logger = slog.New(handler)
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
	return logger.With("game_id", gameID)
}

// setLogger swaps the package logger; tests use slog.New(slog.NewTextHandler(&buf, …)).
func setLogger(l *slog.Logger) {
	logger = l
}
