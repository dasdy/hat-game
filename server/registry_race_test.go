package main

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/gorilla/websocket"
)

// TestConcurrentWSHandlersAndRegistryReads hammers stroke relay and registry lookups from many
// goroutines while a live Drawing Turn runs over WebSocket. It guards the lock contract from
// issue 09: handlers must not read the live Game off-lock, and stroke mutations stay on the
// registry write path. It does not run parallel: it owns several live WebSocket pumps.
//
//nolint:paralleltest // owns live WebSocket pumps and a shared httptest server
func TestConcurrentWSHandlersAndRegistryReads(t *testing.T) {
	registry := NewRegistry()
	hub := NewHub()
	srv := httptest.NewServer(testHandler(registry, hub))
	t.Cleanup(srv.Close)

	gameID, conns, all := reachPlayWS(t, srv, registry)
	t.Cleanup(func() {
		for _, conn := range all {
			_ = conn.Close()
		}
	})
	describerID := configureDrawingRound(t, registry, gameID)
	describer := conns[describerID]
	sendCommand(t, describer, "startTurn", struct{}{})
	drainAll(t, eventTurnStarted, all...)
	sendCommand(t, describer, "strokeStart", strokeStartCmd{
		ID: "race", Color: "#000", Width: 2, Point: strokePointWire{X: 0.1, Y: 0.1},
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
					_, _ = registry.HostID(gameID)
				case 1:
					_, _, _ = registry.HostAndPlayer(gameID, describerID)
				case 2:
					_, _ = registry.HandoffSafe(gameID)
				case 3:
					_, _ = registry.ScopedSnapshot(gameID, describerID)
				case 4:
					_ = registry.StrokePoints(gameID, describerID, "race", []strokePoint{{X: 0.1, Y: 0.2}})
				default:
					_ = writeCommand(conn, "requestSnapshot", struct{}{})
				}
			}
		}(worker)
	}
	waitGroup.Wait()
}

func configureDrawingRound(t *testing.T, registry *Registry, gameID string) string {
	t.Helper()
	registry.mu.Lock()
	game, ok := registry.games[gameID]
	if !ok {
		registry.mu.Unlock()
		t.Fatal("game missing")
	}
	game.Round2Mode = Round2ModeDrawing
	game.Round = drawingRound
	describerID := game.DescriberID
	registry.mu.Unlock()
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
