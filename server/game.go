package main

import (
	"crypto/rand"
	"sync"
	"time"
)

// Stage is the lifecycle stage of a Game. Stages are strict and advance in order
// (see CLAUDE.md): Configuration -> Submission -> Play -> Finished. Only the type is
// established here; no transitions are implemented in this slice.
type Stage int

const (
	StageConfiguration Stage = iota
	StageSubmission
	StagePlay
	StageFinished
)

func (s Stage) String() string {
	switch s {
	case StageConfiguration:
		return "configuration"
	case StageSubmission:
		return "submission"
	case StagePlay:
		return "play"
	case StageFinished:
		return "finished"
	default:
		return "unknown"
	}
}

// Game is the in-memory, process-local state for a single game. There is no persistence
// (ADR 0001): a server restart drops every Game. Player/team/turn logic is intentionally
// absent in this slice — only the fields the reapers read are present.
type Game struct {
	ID       string
	JoinCode string
	Stage    Stage

	// CreatedAt drives the pre-play reaper (must reach Play within 15 minutes).
	CreatedAt time.Time
	// LastProgressAt drives the in-play no-progress reaper (5 minutes). It is set at
	// creation and bumped by every progress event via Registry.RecordProgress.
	LastProgressAt time.Time
}

// Registry is the in-memory store of live Games. It is the single source of truth for
// game existence and is safe for concurrent use.
type Registry struct {
	mu    sync.Mutex
	games map[string]*Game
	now   func() time.Time
}

// NewRegistry returns an empty Registry using the wall clock.
func NewRegistry() *Registry {
	return &Registry{
		games: make(map[string]*Game),
		now:   time.Now,
	}
}

// Create makes a new Game in the Configuration stage with a unique ID and short join
// code, stores it, and returns it.
func (r *Registry) Create() *Game {
	r.mu.Lock()
	defer r.mu.Unlock()

	now := r.now()
	game := &Game{
		ID:             newID(),
		Stage:          StageConfiguration,
		CreatedAt:      now,
		LastProgressAt: now,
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
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.games[id]
}

// RecordProgress bumps a Game's no-progress clock to now. Gameplay calls this on every
// progress event (turn started, Entry guessed, turn ended, Cycle advanced — see CLAUDE.md)
// so the in-play reaper only fires on a genuinely stalled Game. It is a no-op for an unknown
// Game and reports whether the Game existed. The bump is unconditional across stages; the
// reaper only consults LastProgressAt in StagePlay, so bumping earlier is harmless.
func (r *Registry) RecordProgress(id string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	g, ok := r.games[id]
	if !ok {
		return false
	}
	g.LastProgressAt = r.now()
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
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.games)
}

// Snapshot returns a shallow copy of every live Game. The reaper sweeps over this copy so
// it never holds the registry lock while deciding what to reap.
func (r *Registry) Snapshot() []Game {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]Game, 0, len(r.games))
	for _, g := range r.games {
		out = append(out, *g)
	}
	return out
}

func (r *Registry) joinCodeTakenLocked(code string) bool {
	for _, g := range r.games {
		if g.JoinCode == code {
			return true
		}
	}
	return false
}

const (
	joinCodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789" // no easily-confused I/O/0/1
	joinCodeLength   = 5
	idAlphabet       = "abcdefghijklmnopqrstuvwxyz0123456789"
	idLength         = 12
)

// newJoinCode returns a short, human-shareable join code.
func newJoinCode() string {
	return randString(joinCodeAlphabet, joinCodeLength)
}

// newID returns an opaque, hard-to-guess game identifier.
func newID() string {
	return randString(idAlphabet, idLength)
}

func randString(alphabet string, n int) string {
	buf := make([]byte, n)
	if _, err := rand.Read(buf); err != nil {
		// crypto/rand should never fail; if it does there is nothing sensible to recover to.
		panic(err)
	}
	for i := range buf {
		buf[i] = alphabet[int(buf[i])%len(alphabet)]
	}
	return string(buf)
}
