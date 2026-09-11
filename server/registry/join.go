package registry

import (
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

// JoinResult is everything a successful Join produces: the Player's roster view (to broadcast),
// the rejoin token (to relay privately), and the Game's current Host ID. Reconnected is true
// when the join reclaimed a held seat rather than creating a new one.
type JoinResult struct {
	Player      RosterPlayer
	Token       string
	HostID      string
	Reconnected bool
	// Seq is the EventSeq allocated under the registry lock for the playerJoined fan-out.
	Seq uint64
	// SeatEpoch is the connection-claim generation for this seat after this Join/reclaim.
	SeatEpoch uint64
}

// Join seats a client in a Game's lobby. A rejoinToken that matches a held seat reclaims it —
// in any stage, since reconnect is the same snapshot-then-stream path as first connect
// (ADR 0002), not a special case — preserving identity, team, and score. An unknown non-empty
// token still tries ClientKey reclaim; if that misses too, Join rejects with REJOIN_REJECTED
// rather than minting a fresh seat that would orphan the held one (ADR 0019). An empty token
// is a first join: ClientKey dedupes the first-join race (issue 19), and new seats are only
// valid in Configuration. Every rejection is a stable CommandError code the client translates
// (ADR 0004).
func (r *Registry) Join(gameID, nickname, rejoinToken, clientKey string) (JoinResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return JoinResult{}, domain.CommandError{Code: "GAME_NOT_FOUND"}
	}

	// Reclaim path: a matching token restores the existing seat. Only the disconnected mark is
	// cleared; the Host title is not restored here — a Host who returns after the grace window
	// has already lost it to SweepGrace, and comes back as an ordinary connected Player.
	if rejoinToken != "" {
		if player := game.PlayerByToken(rejoinToken); player != nil {
			return r.reclaimLocked(hold(game), player), nil
		}
	}

	// First-join-race dedupe (issue 19) and stale-token recovery (ADR 0019): before a fresh seat
	// exists the client has no RejoinToken, only its ClientKey; a second tab or a skewed token
	// presenting the same key reclaims the seat rather than minting a duplicate.
	if player := game.PlayerByClientKey(clientKey); player != nil {
		return r.reclaimLocked(hold(game), player), nil
	}

	// A non-empty token that matched nothing meant "I am reclaiming"; do not fall through to a
	// fresh Configuration seat (ADR 0019).
	if rejoinToken != "" {
		return JoinResult{}, domain.CommandError{Code: "REJOIN_REJECTED"}
	}

	name, err := domain.ValidateNickname(nickname)
	if err != nil {
		return JoinResult{}, err
	}
	if game.Stage != domain.StageConfiguration {
		return JoinResult{}, domain.CommandError{Code: "WRONG_STAGE"}
	}

	player := &domain.Player{
		ID:          newPlayerID(),
		Nickname:    name,
		RejoinToken: newRejoinToken(),
		ClientKey:   clientKey,
		Connected:   true,
		SeatEpoch:   1,
	}
	game.Players = append(game.Players, player)
	if game.HostID == "" {
		game.HostID = player.ID
	}
	return JoinResult{
		Player:    rosterView(game, player),
		Token:     player.RejoinToken,
		HostID:    game.HostID,
		Seq:       hold(game).nextEventSeq(),
		SeatEpoch: player.SeatEpoch,
	}, nil
}

// reclaimLocked restores a held seat to connected and builds its JoinResult. The Host title is
// left untouched — a Host who returns after the grace window already lost it to SweepGrace and
// comes back an ordinary connected Player.
func (r *Registry) reclaimLocked(game lockedGame, player *domain.Player) JoinResult {
	player.Reconnect()
	player.SeatEpoch++
	return JoinResult{
		Player:      rosterView(game.Game, player),
		Token:       player.RejoinToken,
		HostID:      game.HostID,
		Reconnected: true,
		Seq:         game.nextEventSeq(),
		SeatEpoch:   player.SeatEpoch,
	}
}

// Disconnect marks a Player's seat as held-but-disconnected without removing it: identity,
// team, and score are preserved, and the seat is reclaimed by Join or — for the Host — handed
// off by SweepGrace once the grace window lapses. The Host title is left untouched here so a
// quick reconnect retains it. It reports whether a connected seat was actually marked and the
// EventSeq for the playerDisconnected fan-out. A second Disconnect of the same seat is a no-op.
func (r *Registry) Disconnect(gameID, playerID string) (uint64, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return 0, false
	}
	player := game.PlayerByID(playerID)
	if player == nil || !player.Connected {
		return 0, false
	}
	player.Disconnect(r.now())
	return hold(game).nextEventSeq(), true
}

// HostChange records that a Game's Host role moved to a new connected Player. SweepGrace
// returns these so the caller (the reaper) can broadcast the transfer.
type HostChange struct {
	GameID    string
	OldHostID string
	HostID    string
	Seq       uint64
}

// GraceWindow is how long a disconnected seat is held before it affects the game: a dropped
// Host keeps the role this long, so a quick refresh retains it, and only then is the role
// handed to a connected Player. SweepGrace below applies it; the reaper only supplies the tick
// that calls it, which is why the window lives here rather than with the reaper's TTLs.
const GraceWindow = 30 * time.Second

// SweepGrace hands off any Host whose grace window has lapsed to the earliest-joined connected
// Player. A Host still within grace, or one with no connected successor to take the role, is
// left in place. It returns one HostChange per Game whose Host actually moved.
func (r *Registry) SweepGrace(now time.Time) []HostChange {
	r.mu.Lock()
	defer r.mu.Unlock()
	var changes = make([]HostChange, 0, len(r.games))
	for _, game := range r.games {
		host := game.PlayerByID(game.HostID)
		if host == nil || host.Connected {
			continue
		}
		if now.Sub(host.DisconnectedAt) <= GraceWindow {
			continue // still within grace — the Host may yet reconnect and keep the role
		}
		successor := game.FirstConnectedPlayer()
		if successor == nil {
			continue // nobody connected to take over; leave the role with the absent Host
		}
		oldHostID := game.HostID
		game.HostID = successor.ID
		changes = append(changes, HostChange{
			GameID:    game.ID,
			OldHostID: oldHostID,
			HostID:    game.HostID,
			Seq:       hold(game).nextEventSeq(),
		})
	}
	return changes
}
