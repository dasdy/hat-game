package registry

import (
	"github.com/dasdy/hat-game/server/domain"
)

// Lock domains and their acquisition order.
//
// The server has four lock domains. This is the one place the whole picture is written down;
// the rules used to live as prose spread across the files that happen to observe them
// (broadcaster.go, hub.go's wsConn fields, releaseSeat), stated from one side each, which made
// the global order guesswork. Issue 90 landed the naming convention, this order, and lockedGame:
// expect-lock Registry helpers take lockedGame so a raw *domain.Game from Get does not compile.
//
//  1. Hub.mu         — the connection registry: conns, seq, seatOwner (hub.go).
//  2. Registry.mu    — the games map AND every live Game's contents. One RWMutex covers both by
//     deliberate design (issue 09); Game methods are safe only inside a
//     mutateLocked / drawingMutate / RLock region.
//  3. wsConn.seatMu  — one connection's seat fields (playerID, seatedPlayerIDs, activePlayerID).
//  4. wsConn.sendMu  — one connection's send channel and closed flag. Innermost; usually taken
//     alone by enqueue and close, which is what makes them mutually exclusive.
//
// A goroutine holding a lock may acquire one listed below it, never one above it. In particular:
//
//   - Hub.mu then Registry.mu is the legal nesting, used by releaseSeat and sendSnapshot.
//   - Registry.mu then Hub.mu is therefore forbidden, which is why event fan-out runs after the
//     registry lock is released (see the gameEventTransport contract in broadcaster.go). The
//     registry package never references the hub at all, so this direction is structurally
//     impossible rather than merely discouraged.
//
// The rate-limiter mutexes in ratelimit.go and security.go are independent leaves: they are
// taken alone and never while holding any lock above.
//
// Tests are bound by the same rules. Reading a Game's fields through Registry.Get outside the
// lock races the server's own goroutines; use the guarded accessors (e.g. PlayerConnected)
// instead.

// lockedGame is a live Game whose registry lock is already held.
// hold is the only production constructor. Call it only with r.mu held.
type lockedGame struct{ *domain.Game }

func hold(game *domain.Game) lockedGame { return lockedGame{game} }

func optionalEpoch(seatEpoch []uint64) uint64 {
	if len(seatEpoch) == 0 {
		return 0
	}
	return seatEpoch[0]
}

type namedSeq struct {
	name string
	seq  uint64
}

func stampSeqs(game lockedGame, n int) []uint64 {
	seqs := make([]uint64, n)
	for i := range seqs {
		seqs[i] = game.nextEventSeq()
	}
	return seqs
}

// nextEventSeq advances the Game's sequenced event counter. Call only under Registry.mu, and
// only for mutations that will emit a sequenced wire event.
func (g lockedGame) nextEventSeq() uint64 {
	g.EventSeq++
	return g.EventSeq
}

// gameGuard is a stage/format check run after lock and lookup, before mutation.
type gameGuard func(lockedGame) error

func guardConfiguration(g lockedGame) error {
	if g.Stage != domain.StageConfiguration {
		return domain.CommandError{Code: "WRONG_STAGE"}
	}
	return nil
}

func guardSubmission(g lockedGame) error {
	if g.Stage != domain.StageSubmission {
		return domain.CommandError{Code: "WRONG_STAGE"}
	}
	return nil
}

func guardFinished(g lockedGame) error {
	if g.Stage != domain.StageFinished {
		return domain.CommandError{Code: "WRONG_STAGE"}
	}
	return nil
}

// guardConfigurationRoster rejects roster edits after Configuration (shared-device path).
func guardConfigurationRoster(g lockedGame) error {
	if g.Stage != domain.StageConfiguration {
		return domain.CommandError{Code: "ROSTER_LOCKED"}
	}
	return nil
}

func guardTeamsFormat(g lockedGame) error {
	return g.RequireTeamsFormat()
}

func guardDescriberTurn(playerID string) gameGuard {
	return func(g lockedGame) error {
		if g.Stage != domain.StagePlay {
			return domain.CommandError{Code: "WRONG_STAGE"}
		}
		if playerID == "" || playerID != g.DescriberID {
			return domain.CommandError{Code: "NOT_DESCRIBER"}
		}
		return nil
	}
}

// guardHost re-checks Host authority under the registry write lock so an in-flight command
// cannot complete after a grace transfer changed HostID (check-then-act at the hub gate).
func guardHost(actorID string) gameGuard {
	return func(g lockedGame) error {
		if actorID == "" || actorID != g.HostID {
			return domain.CommandError{Code: "NOT_HOST"}
		}
		return nil
	}
}

// guardSeatEpoch re-checks the connection's claim under the registry lock. Epoch 0 skips the
// check so registry tests that drive commands without a hub seat still compile; the hub always
// passes the epoch stored on the connection at claim time.
func guardSeatEpoch(playerID string, epoch uint64) gameGuard {
	return func(g lockedGame) error {
		if epoch == 0 {
			return nil
		}
		player := g.PlayerByID(playerID)
		if player == nil || player.SeatEpoch != epoch {
			return domain.CommandError{Code: "NOT_JOINED"}
		}
		return nil
	}
}

// mutateLocked acquires the registry write lock, looks up the Game, runs guards, then mutate.
//
//nolint:ireturn // generic helper forwards the mutation closure's result type.
func mutateLocked[T any](
	registry *Registry,
	gameID string,
	mutate func(lockedGame) (T, error),
	guards ...gameGuard,
) (T, error) {
	registry.mu.Lock()
	defer registry.mu.Unlock()
	game, ok := registry.games[gameID]
	if !ok {
		var zero T
		return zero, domain.CommandError{Code: "GAME_NOT_FOUND"}
	}
	held := hold(game)
	for _, guard := range guards {
		if err := guard(held); err != nil {
			var zero T
			return zero, err
		}
	}
	return mutate(held)
}

// drawingMutate runs a Drawing Describer-only mutation under the registry write lock. It returns
// false when the Game is missing or the sender is not the active Drawing Describer.
//
//nolint:ireturn // generic helper forwards the mutation closure's result type.
func drawingMutate[T any](
	registry *Registry,
	gameID, playerID string,
	mutate func(lockedGame) (T, bool),
) (T, bool) {
	registry.mu.Lock()
	defer registry.mu.Unlock()
	game, ok := registry.games[gameID]
	if !ok || !game.RequireDrawingDescriber(playerID) {
		var zero T
		return zero, false
	}
	return mutate(hold(game))
}

// EditUnderLock runs edit against the live Game under the registry write lock, returning false
// when no such Game exists.
//
// It is the escape hatch for tests outside this package that must place a Game in a state no
// command produces -- a Drawing Round mid-Play, an exhausted stroke budget. It skips every stage
// and role guard, so production code must go through the command methods instead. Before the
// registry became its own package these callers reached for Registry.mu and the games map
// directly; this at least keeps the lock discipline in one place (issue 90).
func (r *Registry) EditUnderLock(gameID string, edit func(*domain.Game)) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, ok := r.games[gameID]
	if !ok {
		return false
	}
	edit(game)
	return true
}
