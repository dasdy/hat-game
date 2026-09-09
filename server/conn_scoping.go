package main

import "github.com/dasdy/hat-game/server/registry"

// Connection-side half of recipient scoping. These are the only scoping helpers that take a
// *wsConn, so they stay with the transport when the domain half moves out (ADR 0013).

// mayExecuteHostCommand reports whether this client may send Host commands (ADR 0007).
// The Host seat may act through any Active Player on the device when the Host is seated here.
func mayExecuteHostCommand(conn *wsConn, hostID string) bool {
	if hostID == "" || conn == nil {
		return false
	}
	return conn.hasSeatedPlayer(hostID)
}

// mayExecuteAsPlayer reports whether the Active Player on this connection may send a
// non-Host command as playerID.
func mayExecuteAsPlayer(conn *wsConn, playerID string) bool {
	if playerID == "" || conn == nil {
		return false
	}
	return conn.recipientPlayerID() == playerID
}

// recipientView builds the scoping context for one connection watching a Game.
func recipientView(conn *wsConn, scope *registry.GameScope) registry.RecipientView {
	recipientID := ""
	if conn != nil {
		recipientID = conn.recipientPlayerID()
	}
	return registry.RecipientView{
		RecipientPlayerID: recipientID,
		Perspective:       registry.PerspectiveFor(scope, recipientID),
	}
}
