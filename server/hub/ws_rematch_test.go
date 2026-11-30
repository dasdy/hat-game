package hub

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
)

// TestRematchResnapshotsEveryConnection finishes a Game, rejects a guest's rematch, then checks
// the Host's rematch reaches every connection as a fresh lobby snapshot stamped past the old seq.
func TestRematchResnapshotsEveryConnection(t *testing.T) {
	t.Parallel()
	reg := registry.NewRegistry()
	hub := New()
	srv := httptest.NewServer(testHandler(reg, hub))
	defer srv.Close()

	gameID, _, all := reachPlayWS(t, srv, reg)
	reg.EditUnderLock(gameID, func(game *domain.Game) { game.Finish(time.Now()) })
	finishedSeq := reg.Get(gameID).EventSeq

	sendCommand(t, all[1], "rematch", struct{}{})
	if code := payloadMap(t, expect(t, all[1], eventError))["code"]; code != "NOT_HOST" {
		t.Fatalf("guest rematch code = %v, want NOT_HOST", code)
	}

	sendCommand(t, all[0], "rematch", struct{}{})
	for _, conn := range all {
		env := expect(t, conn, eventSnapshot)
		if env.Seq <= finishedSeq {
			t.Fatalf("snapshot seq = %d, want past %d", env.Seq, finishedSeq)
		}
		payload := payloadMap(t, env)
		if payload["stage"] != domain.StageConfiguration.String() {
			t.Fatalf("snapshot stage = %v, want configuration", payload["stage"])
		}
		if _, hasBoard := payload["scoreboard"]; hasBoard {
			t.Fatal("snapshot still carries the finished scoreboard")
		}
	}
}
