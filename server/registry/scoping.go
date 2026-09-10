package registry

// Recipient scoping for ADR 0002 (per-recipient snapshots and events). Nothing here takes a
// connection: scoping decides what a *recipient* may see, and the hub supplies who that
// recipient is (conn_scoping.go), which is what lets this half sit below the transport.
// ADR 0007's shared-device Host authority is the connection-side half, in conn_scoping.go.

import "github.com/dasdy/hat-game/server/domain"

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
	RecipientPlayerID string
	Perspective       PlayerPerspective
}

// GameScope is an immutable snapshot of the Game fields event scoping needs, captured under the
// registry lock (Registry.ScopeOf) so a broadcast fan-out never reads the live Game while another
// command mutates it. Snapshot scoping also needs author-private Entries, so it runs entirely
// inside the registry lock (Registry.ScopedSnapshot) rather than through this value.
type GameScope struct {
	stage domain.Stage
	// describerID is the current Turn's Describer during Play, or "" otherwise. It is the seam
	// for the Entry-secrecy invariant: only the Describer's events and snapshot carry the Entry.
	describerID  string
	playFormat   domain.PlayFormat
	activeUnitID string            // Team ID (Teams) or Player ID (FFA) — same as activeTeamID()
	playerTeams  map[string]string // Player ID → Team ID; populated for Teams only
}

// scopeFromGame captures the immutable scoping state from a Game. The caller must hold the
// registry lock.
func scopeFromGame(game *domain.Game) GameScope {
	if game == nil {
		return GameScope{}
	}
	scope := GameScope{
		stage:        game.Stage,
		describerID:  game.DescriberID,
		playFormat:   game.PlayFormat,
		activeUnitID: game.ActiveTeamID(),
	}
	if game.PlayFormat == domain.PlayFormatTeams {
		scope.playerTeams = make(map[string]string, len(game.Players))
		for _, player := range game.Players {
			scope.playerTeams[player.ID] = player.TeamID
		}
	}
	return scope
}

// NewGameScope assembles a scope without a live Game, for transport tests that fan events out
// against a hand-built state. Production code captures scopes with Registry.ScopeOf, which reads
// them off the Game under the registry lock; the fields stay unexported so that stays the only
// way a scope enters the system from real state.
func NewGameScope(
	stage domain.Stage, describerID string, format domain.PlayFormat, activeUnitID string, playerTeams map[string]string,
) GameScope {
	return GameScope{
		stage:        stage,
		describerID:  describerID,
		playFormat:   format,
		activeUnitID: activeUnitID,
		playerTeams:  playerTeams,
	}
}

// DescriberID reports the Describer this scope was captured for, or "" outside Play.
func (s GameScope) DescriberID() string { return s.describerID }

// PlayScopeFor returns a minimal Play-stage scope naming describerID. Recap fan-out driven by a
// Turn boundary rather than a command has no captured scope, so it synthesizes one here; the
// Describer-only gate in ScopeEventPayload still needs someone to match against.
func PlayScopeFor(describerID string) GameScope {
	return GameScope{stage: domain.StagePlay, describerID: describerID}
}

// PerspectiveFor classifies how recipientPlayerID relates to the current Game state.
func PerspectiveFor(scope *GameScope, recipientPlayerID string) PlayerPerspective {
	if scope == nil || recipientPlayerID == "" {
		return PerspectiveWatcher
	}
	if scope.stage == domain.StageSubmission {
		return PerspectiveAuthor
	}
	if scope.stage != domain.StagePlay {
		return PerspectiveWatcher
	}
	if recipientPlayerID == scope.describerID {
		return PerspectiveDescriber
	}
	if scope.playFormat == domain.PlayFormatFreeForAll {
		return PerspectiveGuesser
	}
	if teamID := scope.playerTeams[recipientPlayerID]; teamID != "" && teamID == scope.activeUnitID {
		return PerspectiveGuesser
	}
	return PerspectiveWatcher
}

// ScopeSnapshot applies per-recipient filtering to a connect/resnapshot payload (ADR 0002).
// It reads live Game fields (Stage, Submissions), so it must be called under the registry lock
// (Registry.ScopedSnapshot), never against a Game fetched and read outside that lock.
//
//nolint:cyclop // submission, play, recap, and describer-only entry branches share one entry point
func scopeSnapshot(base SnapshotPayload, game *domain.Game, recipientPlayerID string) SnapshotPayload {
	if game == nil || recipientPlayerID == "" {
		return base
	}
	switch game.Stage {
	case domain.StageSubmission:
		base.MyEntries = myEntriesWire(game, recipientPlayerID)
	case domain.StagePlay:
		// Reveal the in-hand Entry to the Describer alone, and only mid-Turn (ADR 0002).
		if base.Turn != nil && game.InTurnProgress() && game.CurrentEntry != nil && recipientPlayerID == game.DescriberID {
			turn := *base.Turn
			turn.Entry = &EntryWire{ID: game.CurrentEntry.ID, Text: game.CurrentEntry.Text}
			base.Turn = &turn
		}
		// Turn recap log: Entry text for the Describer only (ADR 0010).
		if game.InRecap() && base.TurnRecap != nil && recipientPlayerID == game.DescriberID {
			summary := *base.TurnRecap
			summary.Log = turnLogWire(game)
			base.TurnRecap = &summary
		} else if base.TurnRecap != nil {
			summary := *base.TurnRecap
			summary.Log = nil
			base.TurnRecap = &summary
		}
	case domain.StageConfiguration, domain.StageFinished:
		// No author/Describer-private overlay in these stages; the base view is already scoped.
	}
	return base
}

// scopedPayload is implemented by the outbound payloads that carry a top-level secret field.
// The method is unexported, so the set of payloads that can hide something is closed to this
// package -- a hub-side struct cannot opt itself into the gate, and cannot opt out of it either.
type scopedPayload interface {
	scopeFor(view RecipientView) any
}

// ScopeEventPayload is the single authoritative per-recipient gate for the top-level secret
// fields on a sequenced domain event: the author-private Entry on entrySubmitted/entryEdited
// (ADR 0002/0012) and the Describer-only recap Log on turnRecap/turnRecapRevised (ADR 0010). It
// always runs inside scopedBroadcast, so event builders set those fields unconditionally and
// rely on this function to clear them -- no handler re-implements the rule.
//
// Each payload's scopeFor takes a value receiver and returns the modified copy, so scoping one
// event for many recipients never mutates the shared original. That is the same guarantee the
// pre-ADR-0013-phase-3 version got from copying a map before deleting keys, except the compiler
// now knows which fields are secret: adding a secret to a payload means adding it to scopeFor,
// not remembering a string key here. (The nested turn.Entry overlay is a separate, single-layer
// concern applied at construction in TurnEventPayload and ScopeSnapshot.)
func ScopeEventPayload(payload any, scope *GameScope, view RecipientView) any {
	if scope == nil {
		return payload
	}
	if secret, ok := payload.(scopedPayload); ok {
		return secret.scopeFor(view)
	}
	return payload
}
