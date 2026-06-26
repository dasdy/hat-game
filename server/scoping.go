package main

import "slices"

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
	c.seatMu.RLock()
	defer c.seatMu.RUnlock()
	if c.activePlayerID != "" {
		return c.activePlayerID
	}
	return c.playerID
}

// seatedPlayers returns a copy of every Player ID seated on this connection (issue 10
// multi-seat). The copy keeps callers safe from a concurrent reseat mutating the slice.
func (c *wsConn) seatedPlayers() []string {
	if c == nil {
		return nil
	}
	c.seatMu.RLock()
	defer c.seatMu.RUnlock()
	if len(c.seatedPlayerIDs) > 0 {
		out := make([]string, len(c.seatedPlayerIDs))
		copy(out, c.seatedPlayerIDs)
		return out
	}
	if c.playerID != "" {
		return []string{c.playerID}
	}
	return nil
}

func (c *wsConn) hasSeatedPlayer(playerID string) bool {
	if c == nil {
		return false
	}
	c.seatMu.RLock()
	defer c.seatMu.RUnlock()
	if len(c.seatedPlayerIDs) > 0 {
		return slices.Contains(c.seatedPlayerIDs, playerID)
	}
	return c.playerID != "" && c.playerID == playerID
}

// joined reports whether a primary Player has been seated on this connection yet.
func (c *wsConn) joined() bool {
	if c == nil {
		return false
	}
	c.seatMu.RLock()
	defer c.seatMu.RUnlock()
	return c.playerID != ""
}

// setActivePlayer switches the Active Player on this connection (issue 10 Handoff). Callers
// hold the hub lock so the membership check and this write cannot straddle a concurrent eviction.
func (c *wsConn) setActivePlayer(playerID string) {
	c.seatMu.Lock()
	c.activePlayerID = playerID
	c.seatMu.Unlock()
}

// seatPlayer records a Player on this connection and makes them Active when none is set.
func (c *wsConn) seatPlayer(playerID string) {
	c.seatMu.Lock()
	defer c.seatMu.Unlock()
	if c.playerID == "" {
		c.playerID = playerID
	}
	c.seatedPlayerIDs = append(c.seatedPlayerIDs, playerID)
	if c.activePlayerID == "" {
		c.activePlayerID = playerID
	}
}

// removeSeatedPlayer drops one Player from this connection's seat list, resetting primary and
// Active IDs when the removed Player held them.
func (c *wsConn) removeSeatedPlayer(playerID string) {
	if c == nil {
		return
	}
	c.seatMu.Lock()
	defer c.seatMu.Unlock()
	next := make([]string, 0, len(c.seatedPlayerIDs))
	for _, id := range c.seatedPlayerIDs {
		if id != playerID {
			next = append(next, id)
		}
	}
	c.seatedPlayerIDs = next
	if c.playerID == playerID {
		if len(next) > 0 {
			c.playerID = next[0]
		} else {
			c.playerID = ""
		}
	}
	if c.activePlayerID == playerID {
		if len(next) > 0 {
			c.activePlayerID = next[0]
		} else {
			c.activePlayerID = ""
		}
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

// gameScope is an immutable snapshot of the Game fields event scoping needs, captured under the
// registry lock (Registry.ScopeOf) so a broadcast fan-out never reads the live Game while another
// command mutates it. Snapshot scoping also needs author-private Entries, so it runs entirely
// inside the registry lock (Registry.ScopedSnapshot) rather than through this value.
type gameScope struct {
	stage Stage
	// describerID is the current Turn's Describer during Play, or "" otherwise. It is the seam
	// for the Entry-secrecy invariant: only the Describer's events and snapshot carry the Entry.
	describerID string
}

// recipientView builds the scoping context for one connection watching a Game.
func recipientView(conn *wsConn, scope *gameScope) RecipientView {
	recipientID := ""
	if conn != nil {
		recipientID = conn.recipientPlayerID()
	}
	return RecipientView{
		Conn:              conn,
		RecipientPlayerID: recipientID,
		Perspective:       perspectiveFor(scope, recipientID),
	}
}

// perspectiveFor classifies how recipientPlayerID relates to the current Game state.
func perspectiveFor(scope *gameScope, recipientPlayerID string) PlayerPerspective {
	if scope == nil || recipientPlayerID == "" {
		return PerspectiveWatcher
	}
	if scope.stage == StageSubmission {
		return PerspectiveAuthor
	}
	if scope.stage == StagePlay && recipientPlayerID == scope.describerID {
		return PerspectiveDescriber
	}
	// Guesser vs. watcher hinges on Team membership, which scoping does not need: only the
	// Describer is Entry-privileged, and the client classifies guesser/watcher from its roster.
	return PerspectiveWatcher
}

// scopeSnapshot applies per-recipient filtering to a connect/resnapshot payload (ADR 0002).
// It reads live Game fields (Stage, Submissions), so it must be called under the registry lock
// (Registry.ScopedSnapshot), never against a Game fetched and read outside that lock.
func scopeSnapshot(base snapshotPayload, game *Game, recipientPlayerID string) snapshotPayload {
	if game == nil || recipientPlayerID == "" {
		return base
	}
	switch game.Stage {
	case StageSubmission:
		base.MyEntries = game.myEntriesWire(recipientPlayerID)
	case StagePlay:
		// Reveal the in-hand Entry to the Describer alone, and only mid-Turn (ADR 0002).
		if base.Turn != nil && game.TurnActive && game.CurrentEntry != nil && recipientPlayerID == game.DescriberID {
			turn := *base.Turn
			turn.Entry = &entryWire{ID: game.CurrentEntry.ID, Text: game.CurrentEntry.Text}
			base.Turn = &turn
		}
	case StageConfiguration, StageFinished:
		// No author/Describer-private overlay in these stages; the base view is already scoped.
	}
	return base
}

// scopeEventPayload applies per-recipient filtering to a sequenced domain event payload.
func scopeEventPayload(payload any, scope *gameScope, view RecipientView) any {
	if scope == nil {
		return payload
	}
	object, ok := payload.(map[string]any)
	if !ok {
		return payload
	}
	if view.RecipientPlayerID != "" {
		if authorID, ok := object["playerId"].(string); ok && authorID != view.RecipientPlayerID {
			delete(object, "entry")
		}
	} else {
		delete(object, "entry")
	}
	return object
}
