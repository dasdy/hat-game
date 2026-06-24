package main

// Recipient scoping for ADR 0002 (per-recipient snapshots and events) and ADR 0007
// (shared-device Host authority). Gameplay issues 05 and 10 build on these helpers rather
// than scoping by conn.playerID alone.

// PlayerPerspective is how a recipient experiences the current Turn or Submission flow.
// Issue 05 uses Describer vs guesser/watcher; issue 04 uses Author for private Entries.
type PlayerPerspective string

const (
	PerspectiveAuthor    PlayerPerspective = "author"
	PerspectiveDescriber PlayerPerspective = "describer"
	PerspectiveGuesser   PlayerPerspective = "guesser"
	PerspectiveWatcher   PlayerPerspective = "watcher"
)

// RecipientView is the server-side view of one connection's current recipient for scoping.
type RecipientView struct {
	Conn              *wsConn
	RecipientPlayerID string
	Perspective       PlayerPerspective
}

// recipientPlayerID returns the Active Player on this connection — who the phone is acting
// as for author-private and Describer-private data (issue 10). Before activatePlayer lands,
// the first seated Player is the implicit Active Player.
func (c *wsConn) recipientPlayerID() string {
	if c == nil {
		return ""
	}
	if c.activePlayerID != "" {
		return c.activePlayerID
	}
	return c.playerID
}

// seatedPlayers returns every Player ID seated on this connection (issue 10 multi-seat).
func (c *wsConn) seatedPlayers() []string {
	if c == nil {
		return nil
	}
	if len(c.seatedPlayerIDs) > 0 {
		return c.seatedPlayerIDs
	}
	if c.playerID != "" {
		return []string{c.playerID}
	}
	return nil
}

func (c *wsConn) hasSeatedPlayer(playerID string) bool {
	for _, id := range c.seatedPlayers() {
		if id == playerID {
			return true
		}
	}
	return false
}

// seatPlayer records a Player on this connection and makes them Active when none is set.
func (c *wsConn) seatPlayer(playerID string) {
	if c.playerID == "" {
		c.playerID = playerID
	}
	c.seatedPlayerIDs = append(c.seatedPlayerIDs, playerID)
	if c.activePlayerID == "" {
		c.activePlayerID = playerID
	}
}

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
func recipientView(conn *wsConn, game *Game) RecipientView {
	recipientID := ""
	if conn != nil {
		recipientID = conn.recipientPlayerID()
	}
	return RecipientView{
		Conn:              conn,
		RecipientPlayerID: recipientID,
		Perspective:       perspectiveFor(game, recipientID),
	}
}

// perspectiveFor classifies how recipientPlayerID relates to the current Game state.
// Until Play and Submission exist every recipient is a watcher; issues 04/05 fill this in.
func perspectiveFor(game *Game, recipientPlayerID string) PlayerPerspective { //nolint:unparam // stub until issue 05
	if game == nil || recipientPlayerID == "" {
		return PerspectiveWatcher
	}
	// TODO(issue 04): return PerspectiveAuthor when recipient is writing their Entries.
	// TODO(issue 05): return PerspectiveDescriber / Guesser / Watcher from turn state.
	return PerspectiveWatcher
}

// scopeSnapshot applies per-recipient filtering to a connect/resnapshot payload (ADR 0002).
// The lobby roster is identical for every recipient today; secret Entry text is omitted
// unless the recipient is the Describer once Play exists.
func scopeSnapshot(base snapshotPayload, game *Game, recipientPlayerID string) snapshotPayload {
	_ = game
	_ = recipientPlayerID
	return base
}

// scopeEventPayload applies per-recipient filtering to a sequenced domain event payload.
func scopeEventPayload(payload any, game *Game, view RecipientView) any {
	_ = game
	_ = view
	return payload
}
