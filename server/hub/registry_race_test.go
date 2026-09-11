package hub

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/registry"
	"github.com/gorilla/websocket"
)

// TestConcurrentWSHandlersAndRegistryReads hammers stroke relay and registry lookups from many
// goroutines while a live Drawing Turn runs over WebSocket. It guards the lock contract from
// issue 09: handlers must not read the live Game off-lock, and stroke mutations stay on the
// registry write path. It does not run parallel: it owns several live WebSocket pumps.
//
//nolint:paralleltest // owns live WebSocket pumps and a shared httptest server
func TestConcurrentWSHandlersAndRegistryReads(t *testing.T) {
	reg := registry.NewRegistry()
	hub := New()
	srv := httptest.NewServer(testHandler(reg, hub))
	t.Cleanup(srv.Close)

	gameID, conns, all := reachPlayWS(t, srv, reg)
	t.Cleanup(func() {
		for _, conn := range all {
			_ = conn.Close()
		}
	})
	describerID := configureDrawingRound(t, reg, gameID)
	describer := conns[describerID]
	sendCommand(t, describer, "startTurn", struct{}{})
	drainAll(t, eventTurnStarted, all...)
	sendCommand(t, describer, "strokeStart", strokeStartCmd{
		ID: "race", Color: "#000", Width: 2, Point: registry.StrokePointWire{X: 0.1, Y: 0.1},
	})

	workers := len(all)
	var waitGroup sync.WaitGroup
	waitGroup.Add(workers)
	for worker := range workers {
		go func(worker int) {
			defer waitGroup.Done()
			conn := all[worker]
			for j := range 50 {
				switch (worker + j) % 6 {
				case 0:
					_, _ = reg.HostID(gameID)
				case 1:
					_, _, _ = reg.HostAndPlayer(gameID, describerID)
				case 2:
					_, _ = reg.HandoffSafe(gameID)
				case 3:
					_, _, _ = reg.ScopedSnapshot(gameID, describerID)
				case 4:
					_, _ = reg.StrokePoints(gameID, describerID, "race", []domain.StrokePoint{{X: 0.1, Y: 0.2}})
				default:
					_ = writeCommand(conn, "requestSnapshot", struct{}{})
				}
			}
		}(worker)
	}
	waitGroup.Wait()
}

func configureDrawingRound(t *testing.T, reg *registry.Registry, gameID string) string {
	t.Helper()
	var describerID string
	if !reg.EditUnderLock(gameID, func(game *domain.Game) {
		game.Round2Mode = domain.Round2ModeDrawing
		game.Round = domain.DrawingRound
		describerID = game.DescriberID
	}) {
		t.Fatal("game missing")
	}
	return describerID
}

func writeCommand(conn *websocket.Conn, cmdType string, payload any) error {
	raw, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("marshal %s command: %w", cmdType, err)
	}
	if err := conn.WriteJSON(command{Type: cmdType, Payload: raw}); err != nil {
		return fmt.Errorf("write %s command: %w", cmdType, err)
	}
	return nil
}
