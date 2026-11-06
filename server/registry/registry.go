// Package registry is the in-memory store of live Games and the guarded shell over the rules.
//
// It owns the single RWMutex that guards both the games map and every domain.Game's contents
// (issue 09, registry_mutate.go), so all mutation enters through a Registry method and runs
// inside mutateLocked or drawingMutate. Nothing here imports the hub or net/http: the
// dependency runs main -> hub -> registry -> domain, never back (ADR 0013).
//
// The split with domain is by responsibility, not by subject. domain owns what the rules do to a
// Game; this package owns everything that needs the lock, the clock, the shuffle, identity
// generation, or the wire. That is why the outbound DTOs (wire.go) and their projections
// (wire_views.go) live here: they are the shell's output vocabulary, which is what lets domain
// carry no wire types at all. The projections take a *domain.Game rather than hanging off it for
// the same reason.
package registry

import (
	"math/rand/v2"
	"strings"
	"sync"
	"time"

	"github.com/dasdy/hat-game/server/domain"
)

const (
	// RegistryFullCode is returned by Create when the live-Game count is at the admission cap
	// (issue 82). Stable wire code (ADR 0004); handleCreateGame maps it to HTTP 503.
	RegistryFullCode = "REGISTRY_FULL"
	// DefaultMaxGames caps concurrent live Games so an attacker rotating IPs cannot create Games
	// faster than the reaper reclaims them and exhaust host memory (issue 82; every Game is
	// resident heap, ADR 0001). High enough that dev modeling and any real party never reach it,
	// yet protective for a small single-host deployment. Overridable via HAT_MAX_GAMES; a value of
	// 0 disables the cap (unlimited escape hatch for dev).
	DefaultMaxGames = 1000
)

// Registry is the in-memory store of live Games. It is the single source of truth for
// game existence and is safe for concurrent use.
//
// Read-only methods use RLock; mutating methods use Lock. Get returns a live *Game pointer;
// callers must not read or mutate Game fields through that pointer unless they hold the
// registry write lock (via a mutating Registry method). For consistent reads, use
// ScopedSnapshot or ScopeOf, which hold RLock for the full read.
type Registry struct {
	mu        sync.RWMutex
	games     map[string]*domain.Game
	joinCodes map[string]string // join code → game ID; kept in sync on create/delete
	now       func() time.Time
	shuffle   func(n int, swap func(i, j int))
	// orderShuffle randomizes the Turn-rotation order once at StartPlay (issue 71, ADR 0015):
	// the rotation-unit order and, in Teams, each Team's Describer order. It defaults to a no-op
	// (identity) so the engine core is deterministic — Team 1 / Player 1 first — and every
	// existing test keeps a stable order without pinning. Production wires rand.Shuffle in main.
	orderShuffle func(n int, swap func(i, j int))
	// maxGames is the admission cap on concurrent live Games (issue 82); 0 disables it. Set from
	// DefaultMaxGames by NewRegistry; main overrides it from HAT_MAX_GAMES (mirrors orderShuffle's
	// post-construction injection). Enforced in Create under the write lock.
	maxGames int
}

// RegistryOption configures a Registry at construction. The seams it covers -- the clock, the
// two shuffles, and the admission cap -- are the Registry's whole injectable surface, and both
// main and the tests need them. They were assigned as unexported fields after NewRegistry
// returned, which only worked while everything shared package main; ADR 0013 (issue 89) splits
// the registry out, so the seams need an exported way in.
type RegistryOption func(*Registry)

// WithClock pins the Registry clock, so tests place Games at a precise point in time and drive
// deadline-sensitive paths without sleeping (ADR 0002: the server owns the clock).
func WithClock(now func() time.Time) RegistryOption {
	return func(r *Registry) { r.now = now }
}

// WithShuffle pins the Hat draw order (hat_draw.go). Tests pass identity to make the draw
// sequence match submission order; the parity harness relies on this to compare engines.
func WithShuffle(shuffle func(n int, swap func(i, j int))) RegistryOption {
	return func(r *Registry) { r.shuffle = shuffle }
}

// WithOrderShuffle pins the Turn-rotation shuffle applied once at StartPlay (issue 71, ADR 0015):
// the rotation-unit order and, in Teams, each Team's Describer order. Production passes
// rand.Shuffle; leaving it unset keeps the deterministic identity order.
func WithOrderShuffle(shuffle func(n int, swap func(i, j int))) RegistryOption {
	return func(r *Registry) { r.orderShuffle = shuffle }
}

// WithMaxGames sets the admission cap on concurrent live Games (issue 82). Zero disables it.
func WithMaxGames(maxGames int) RegistryOption {
	return func(r *Registry) { r.maxGames = maxGames }
}

// NewRegistry returns an empty Registry using the wall clock. orderShuffle defaults to a no-op:
// the caller (main) injects rand.Shuffle for real games; tests inject a known permutation.
func NewRegistry(opts ...RegistryOption) *Registry {
	registry := &Registry{
		games:        make(map[string]*domain.Game),
		joinCodes:    make(map[string]string),
		now:          time.Now,
		shuffle:      rand.Shuffle,
		orderShuffle: func(int, func(int, int)) {},
		maxGames:     DefaultMaxGames,
	}
	for _, opt := range opts {
		opt(registry)
	}
	return registry
}

// Create makes a new Game in the Configuration stage with a unique ID and short join
// code, stores it, and returns it. Optional GameParams override timing defaults.
func (r *Registry) Create(params ...domain.GameParams) (*domain.Game, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	// Admission cap: reject rather than append when at the ceiling, so the live-Game count has a
	// steady-state bound the reaper's lifetime TTLs cannot provide (issue 82). The check and the
	// insert below share this one lock hold, so it is atomic against concurrent Creates. Rejection
	// is a returned error, never a panic (issue 51).
	if r.maxGames > 0 && len(r.games) >= r.maxGames {
		return nil, domain.CommandError{Code: RegistryFullCode}
	}

	var raw domain.GameParams
	if len(params) > 0 {
		raw = params[0]
	}
	normalized, err := domain.NormalizeGameParams(raw)
	if err != nil {
		return nil, err
	}

	now := r.now()
	game := &domain.Game{
		ID:                   newID(),
		Stage:                domain.StageConfiguration,
		Teams:                defaultTeams(),
		PlayFormat:           domain.PlayFormatTeams,
		Round2Mode:           domain.Round2ModeDrawing,
		CreatedAt:            now,
		LastProgressAt:       now,
		TurnDurations:        normalized.TurnDurations,
		IntermissionDuration: normalized.IntermissionDuration,
		RecapDuration:        normalized.RecapDuration,
		EntriesPerPlayer:     domain.DefaultEntriesPerPlayer,
	}
	// Keep generating until the join code is unique among live games.
	for {
		game.JoinCode = newJoinCode()
		if _, taken := r.joinCodes[game.JoinCode]; !taken {
			break
		}
	}
	r.games[game.ID] = game
	r.joinCodes[game.JoinCode] = game.ID
	return game, nil
}

// Get returns the Game with the given ID, or nil if it does not exist.
func (r *Registry) Get(id string) *domain.Game {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.games[id]
}

// Exists reports whether a Game with the given ID is live. Callers that only need presence
// should use this instead of dereferencing Get's live pointer off-lock.
func (r *Registry) Exists(id string) bool {
	r.mu.RLock()
	defer r.mu.RUnlock()
	_, ok := r.games[id]
	return ok
}

// HostID returns the Host Player ID for a live Game. The second result is false when the Game
// is unknown.
func (r *Registry) HostID(gameID string) (string, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	game, ok := r.games[gameID]
	if !ok {
		return "", false
	}
	return game.HostID, true
}

// HostAndPlayer returns the Host ID and whether playerID is seated, under the registry lock.
// The third result is false when the Game is unknown.
func (r *Registry) HostAndPlayer(gameID, playerID string) (string, bool, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	game, exists := r.games[gameID]
	if !exists {
		return "", false, false
	}
	return game.HostID, game.PlayerByID(playerID) != nil, true
}

// HandoffSafe reports whether the Game is at a neutral point where the Active Player may switch
// on a shared device (issue 10). The second result is false when the Game is unknown.
func (r *Registry) HandoffSafe(gameID string) (bool, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	game, ok := r.games[gameID]
	if !ok {
		return false, false
	}
	return domain.HandoffSafe(game), true
}

// PenaltyContext captures Hat size and whether an Entry is in hand, for diagnostic logging before
// a Penalty mutation. The third result is false when the Game is unknown.
func (r *Registry) PenaltyContext(gameID string) (int, bool, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	game, exists := r.games[gameID]
	if !exists {
		return 0, false, false
	}
	return len(game.Hat), game.InTurnProgress() && game.CurrentEntry != nil, true
}

// PlayerConnected reports a Player's live connection flag under the registry lock, so a reader
// is ordered against the concurrent Disconnect/reconnect writes (which also hold the lock). The
// second result reports whether the Player was found.
func (r *Registry) PlayerConnected(gameID, playerID string) (bool, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	game, ok := r.games[gameID]
	if !ok {
		return false, false
	}
	player := game.PlayerByID(playerID)
	if player == nil {
		return false, false
	}
	return player.Connected, true
}

// GetByJoinCode resolves a human-entered join code to its Game ID. The lookup is
// case-insensitive (codes are uppercase); it returns "" and false when no live Game matches.
func (r *Registry) GetByJoinCode(code string) (string, bool) {
	want := strings.ToUpper(strings.TrimSpace(code))
	r.mu.RLock()
	defer r.mu.RUnlock()
	id, ok := r.joinCodes[want]
	return id, ok
}

// RecordProgress bumps a Game's no-progress clock to now. It is a no-op for an unknown Game
// and reports whether the Game existed. The bump is unconditional across stages; the reaper
// only consults LastProgressAt in StagePlay, so bumping earlier is harmless.
func (r *Registry) RecordProgress(id string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	g, ok := r.games[id]
	if !ok {
		return false
	}
	r.recordProgressLocked(hold(g))
	return true
}

// Delete removes the Game with the given ID. It is a no-op if the Game is already gone.
func (r *Registry) Delete(gameID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.deleteLocked(gameID)
}

// DeleteIf removes the Game only when stillExpired returns true for the live Game under the
// write lock. Use this for compare-and-delete reaps so a progress bump or stage change between
// a snapshot observation and delete cannot drop a still-alive Game. Returns true when deleted.
// stillExpired is true when the live Game is still past its TTL (delete); false keeps it.
func (r *Registry) DeleteIf(gameID string, stillExpired func(*domain.Game) bool) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, ok := r.games[gameID]
	if !ok {
		return false
	}
	if !stillExpired(game) {
		return false
	}
	r.deleteLocked(gameID)
	return true
}

// Len reports how many Games are currently live.
func (r *Registry) Len() int {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return len(r.games)
}

// Snapshot returns a shallow copy of every live Game. The reaper sweeps over this copy so
// it never holds the registry lock while deciding what to reap.
func (r *Registry) Snapshot() []domain.Game {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]domain.Game, 0, len(r.games))
	for _, g := range r.games {
		out = append(out, *g)
	}
	return out
}

func (r *Registry) deleteLocked(gameID string) {
	if game, ok := r.games[gameID]; ok {
		delete(r.joinCodes, game.JoinCode)
	}
	delete(r.games, gameID)
}

// recordProgressLocked bumps a Game's no-progress clock to now.
// Gameplay progress paths call this on turn started, Entry guessed, turn ended, and round
// advanced so the in-play reaper only fires on a genuinely stalled Game.
func (r *Registry) recordProgressLocked(game lockedGame) {
	game.RecordProgress(r.now())
}
