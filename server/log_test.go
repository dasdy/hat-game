package main

import (
	"os"
	"testing"

	"github.com/dasdy/hat-game/server/internal/logging"
)

func TestMain(m *testing.M) {
	logging.Init()
	os.Exit(m.Run())
}
