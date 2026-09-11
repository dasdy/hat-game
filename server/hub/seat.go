package hub

import "slices"

// Connection/seat state on wsConn. The hub lock + seatMu contract is documented on the struct
// in hub.go.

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

func (c *wsConn) setSeatEpoch(playerID string, epoch uint64) {
	c.seatMu.Lock()
	defer c.seatMu.Unlock()
	if c.seatEpochs == nil {
		c.seatEpochs = make(map[string]uint64)
	}
	c.seatEpochs[playerID] = epoch
}

func (c *wsConn) seatEpoch(playerID string) uint64 {
	if c == nil {
		return 0
	}
	c.seatMu.RLock()
	defer c.seatMu.RUnlock()
	return c.seatEpochs[playerID]
}

// seatPlayer records a Player on this connection and makes them Active when none is set.
func (c *wsConn) seatPlayer(playerID string) {
	c.seatMu.Lock()
	defer c.seatMu.Unlock()
	if c.playerID == "" {
		c.playerID = playerID
	}
	if !slices.Contains(c.seatedPlayerIDs, playerID) {
		c.seatedPlayerIDs = append(c.seatedPlayerIDs, playerID)
	}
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
