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
	describerID  string
	playFormat   PlayFormat
	activeUnitID string            // Team ID (Teams) or Player ID (FFA) — same as activeTeamID()
	playerTeams  map[string]string // Player ID → Team ID; populated for Teams only
}

// scopeFromGame captures the immutable scoping state from a Game. The caller must hold the
// registry lock.
func scopeFromGame(game *Game) gameScope {
	if game == nil {
		return gameScope{}
	}
	scope := gameScope{
		stage:        game.Stage,
		describerID:  game.DescriberID,
		playFormat:   game.PlayFormat,
		activeUnitID: game.activeTeamID(),
	}
	if game.PlayFormat == PlayFormatTeams {
		scope.playerTeams = make(map[string]string, len(game.Players))
		for _, player := range game.Players {
			scope.playerTeams[player.ID] = player.TeamID
		}
	}
	return scope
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
	if scope.stage != StagePlay {
		return PerspectiveWatcher
	}
	if recipientPlayerID == scope.describerID {
		return PerspectiveDescriber
	}
	if scope.playFormat == PlayFormatFreeForAll {
		return PerspectiveGuesser
	}
	if teamID := scope.playerTeams[recipientPlayerID]; teamID != "" && teamID == scope.activeUnitID {
		return PerspectiveGuesser
	}
	return PerspectiveWatcher
}

// scopeSnapshot applies per-recipient filtering to a connect/resnapshot payload (ADR 0002).
// It reads live Game fields (Stage, Submissions), so it must be called under the registry lock
// (Registry.ScopedSnapshot), never against a Game fetched and read outside that lock.
//
//nolint:cyclop // submission, play, recap, and describer-only entry branches share one entry point
func scopeSnapshot(base snapshotPayload, game *Game, recipientPlayerID string) snapshotPayload {
	if game == nil || recipientPlayerID == "" {
		return base
	}
	switch game.Stage {
	case StageSubmission:
		base.MyEntries = game.myEntriesWire(recipientPlayerID)
	case StagePlay:
		// Reveal the in-hand Entry to the Describer alone, and only mid-Turn (ADR 0002).
		if base.Turn != nil && game.inTurnProgress() && game.CurrentEntry != nil && recipientPlayerID == game.DescriberID {
			turn := *base.Turn
			turn.Entry = &entryWire{ID: game.CurrentEntry.ID, Text: game.CurrentEntry.Text}
			base.Turn = &turn
		}
		// Turn recap log: Entry text for the Describer only (ADR 0010).
		if game.inRecap() && base.TurnRecap != nil && recipientPlayerID == game.DescriberID {
			summary := *base.TurnRecap
			summary.Log = game.turnLogWire()
			base.TurnRecap = &summary
		} else if base.TurnRecap != nil {
			summary := *base.TurnRecap
			summary.Log = nil
			base.TurnRecap = &summary
		}
	case StageConfiguration, StageFinished:
		// No author/Describer-private overlay in these stages; the base view is already scoped.
	}
	return base
}

// scopeEventPayload is the single authoritative per-recipient gate for the top-level secret
// fields on a sequenced domain event: the author-private `entry` and the Describer-only recap
// `log` (ADR 0002/0012, 0010). It always runs inside scopedBroadcast, so event builders include
// those fields unconditionally and rely on this function to strip them — no handler re-implements
// the rule. (The nested turn.Entry overlay is a separate, single-layer concern scoped at
// construction in turnEventPayload / scopeSnapshot; this function only filters top-level keys.)
// It returns a shallow copy of map payloads so the same event can be scoped for multiple
// recipients without mutating a shared map.
func scopeEventPayload(payload any, scope *gameScope, view RecipientView) any {
	if scope == nil {
		return payload
	}
	object, ok := payload.(map[string]any)
	if !ok {
		return payload
	}
	scoped := make(map[string]any, len(object))
	for key, value := range object {
		scoped[key] = value
	}
	if view.RecipientPlayerID != "" {
		if authorID, ok := scoped["playerId"].(string); ok && authorID != view.RecipientPlayerID {
			delete(scoped, "entry")
		}
		if view.Perspective != PerspectiveDescriber {
			delete(scoped, "log")
		}
	} else {
		delete(scoped, "entry")
		delete(scoped, "log")
	}
	return scoped
}
