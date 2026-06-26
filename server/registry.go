package main

import (
	"math/rand/v2"
	"strings"
	"sync"
	"time"
)

// Registry is the in-memory store of live Games. It is the single source of truth for
// game existence and is safe for concurrent use.
//
// Read-only methods use RLock; mutating methods use Lock. Get returns a live *Game pointer;
// callers must not read or mutate Game fields through that pointer unless they hold the
// registry write lock (via a mutating Registry method). For consistent reads, use
// ScopedSnapshot or ScopeOf, which hold RLock for the full read.
type Registry struct {
	mu      sync.RWMutex
	games   map[string]*Game
	now     func() time.Time
	shuffle func(n int, swap func(i, j int))
}

// NewRegistry returns an empty Registry using the wall clock.
func NewRegistry() *Registry {
	return &Registry{
		games:   make(map[string]*Game),
		now:     time.Now,
		shuffle: rand.Shuffle,
	}
}

// Create makes a new Game in the Configuration stage with a unique ID and short join
// code, stores it, and returns it. Optional GameParams override timing defaults.
func (r *Registry) Create(params ...GameParams) *Game {
	r.mu.Lock()
	defer r.mu.Unlock()

	var raw GameParams
	if len(params) > 0 {
		raw = params[0]
	}
	normalized, err := normalizeGameParams(raw)
	if err != nil {
		panic("registry.Create: " + err.Error())
	}

	now := r.now()
	game := &Game{
		ID:                   newID(),
		Stage:                StageConfiguration,
		Teams:                defaultTeams(),
		PlayFormat:           PlayFormatTeams,
		CreatedAt:            now,
		LastProgressAt:       now,
		TurnDuration:         normalized.TurnDuration,
		IntermissionDuration: normalized.IntermissionDuration,
		EntriesPerPlayer:     defaultEntriesPerPlayer,
	}
	// Keep generating until the join code is unique among live games.
	for {
		game.JoinCode = newJoinCode()
		if !r.joinCodeTakenLocked(game.JoinCode) {
			break
		}
	}
	r.games[game.ID] = game
	return game
}

// Get returns the Game with the given ID, or nil if it does not exist.
func (r *Registry) Get(id string) *Game {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.games[id]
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
	player := game.playerByID(playerID)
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
	for _, g := range r.games {
		if g.JoinCode == want {
			return g.ID, true
		}
	}
	return "", false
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
	r.recordProgressLocked(g)
	return true
}

// Delete removes the Game with the given ID. It is a no-op if the Game is already gone.
func (r *Registry) Delete(id string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.games, id)
}

// Len reports how many Games are currently live.
func (r *Registry) Len() int {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return len(r.games)
}

// Snapshot returns a shallow copy of every live Game. The reaper sweeps over this copy so
// it never holds the registry lock while deciding what to reap.
func (r *Registry) Snapshot() []Game {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]Game, 0, len(r.games))
	for _, g := range r.games {
		out = append(out, *g)
	}
	return out
}

// recordProgressLocked bumps a Game's no-progress clock to now. The caller must hold r.mu for write.
// Gameplay progress paths call this on turn started, Entry guessed, turn ended, and round
// advanced so the in-play reaper only fires on a genuinely stalled Game.
func (r *Registry) recordProgressLocked(game *Game) {
	game.LastProgressAt = r.now()
}

func (r *Registry) requireConfiguration(game *Game) error {
	if game.Stage != StageConfiguration {
		return commandError{Code: "WRONG_STAGE"}
	}
	return nil
}

// requireDescriberTurn validates a Turn command from playerID: the Game must be in Play and
// playerID must be the current Describer. It returns the live Game for the caller to act on.
func (r *Registry) requireDescriberTurn(gameID, playerID string) (*Game, error) {
	game, exists := r.games[gameID]
	if !exists {
		return nil, commandError{Code: "GAME_NOT_FOUND"}
	}
	if game.Stage != StagePlay {
		return nil, commandError{Code: "WRONG_STAGE"}
	}
	if playerID == "" || playerID != game.DescriberID {
		return nil, commandError{Code: "NOT_DESCRIBER"}
	}
	return game, nil
}

func (r *Registry) joinCodeTakenLocked(code string) bool {
	for _, g := range r.games {
		if g.JoinCode == code {
			return true
		}
	}
	return false
}
