package hub

import (
	"os"
	"testing"

	"github.com/dasdy/hat-game/server/internal/testutil"
)

func TestMain(m *testing.M) {
	testutil.InitTestLogging()
	os.Exit(m.Run())
}
