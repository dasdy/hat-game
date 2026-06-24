package main

import (
	"crypto/rand"
	"strings"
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
// (ADR 0001): a server restart drops every Game. Team/turn logic is intentionally absent in
// this slice — only the lobby roster and the fields the reapers read are present.
type Game struct {
	ID       string
	JoinCode string
	Stage    Stage

	// Players is the lobby roster, in join order. A Player is connection-bound in this
	// slice: it exists while a client is connected and is removed on disconnect (the rejoin
	// token + grace window that survive a drop arrive in issue 02).
	Players []*Player
	// HostID is the ID of the Host Player (the creator, or the first to join), or "" when
	// no Player is present. The Host has lobby authority; the role passes to the next
	// remaining Player when the Host leaves.
	HostID string

	// CreatedAt drives the pre-play reaper (must reach Play within 15 minutes).
	CreatedAt time.Time
	// LastProgressAt drives the in-play no-progress reaper (5 minutes). It is set at
	// creation and bumped by every progress event via Registry.RecordProgress.
	LastProgressAt time.Time
}

// Player is a connected participant identified by a nickname (CONTEXT.md). RejoinToken is
// issued on join and stored client-side; honoring it across a reconnect is issue 02.
type Player struct {
	ID          string
	Nickname    string
	RejoinToken string
}

// rosterPlayer is the JSON view of a Player sent to clients. The secret RejoinToken is never
// part of the roster — it is relayed once, privately, in the welcome ack (see ws.go).
type rosterPlayer struct {
	ID       string `json:"id"`
	Nickname string `json:"nickname"`
	IsHost   bool   `json:"isHost"`
}

// commandError is a domain rejection carrying a stable, language-neutral wire code (ADR 0004).
// The client maps the code to a localized message; the server never sends prose.
type commandError struct {
	Code string
}

func (e commandError) Error() string { return e.Code }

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

// GetByJoinCode resolves a human-entered join code to its Game ID. The lookup is
// case-insensitive (codes are uppercase); it returns "" and false when no live Game matches.
func (r *Registry) GetByJoinCode(code string) (string, bool) {
	want := strings.ToUpper(strings.TrimSpace(code))
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, g := range r.games {
		if g.JoinCode == want {
			return g.ID, true
		}
	}
	return "", false
}

const maxNicknameLen = 24

// joinResult is everything a successful Join produces: the new Player's roster view (to
// broadcast), the freshly issued rejoin token (to relay privately), and the Game's current
// Host ID (which the join may have set).
type joinResult struct {
	Player rosterPlayer
	Token  string
	HostID string
}

// Join adds a Player with the given nickname to a Game's lobby. The first Player to join
// becomes the Host. Joining is only valid in the Configuration stage; every rejection is a
// stable commandError code the client can translate (ADR 0004).
func (r *Registry) Join(gameID, nickname string) (joinResult, error) {
	name := strings.TrimSpace(nickname)
	if name == "" || len([]rune(name)) > maxNicknameLen {
		return joinResult{}, commandError{Code: "NICKNAME_INVALID"}
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return joinResult{}, commandError{Code: "GAME_NOT_FOUND"}
	}
	if game.Stage != StageConfiguration {
		return joinResult{}, commandError{Code: "WRONG_STAGE"}
	}

	player := &Player{ID: newPlayerID(), Nickname: name, RejoinToken: newRejoinToken()}
	game.Players = append(game.Players, player)
	if game.HostID == "" {
		game.HostID = player.ID
	}
	return joinResult{
		Player: rosterPlayer{ID: player.ID, Nickname: player.Nickname, IsHost: game.HostID == player.ID},
		Token:  player.RejoinToken,
		HostID: game.HostID,
	}, nil
}

// Leave removes a Player from a Game's lobby. If the departing Player was the Host, the role
// passes to the next remaining Player (or "" when the lobby is now empty). It returns the new
// Host ID and whether the Player was actually present, so the caller can broadcast the change.
func (r *Registry) Leave(gameID, playerID string) (string, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return "", false
	}
	idx := -1
	for i, player := range game.Players {
		if player.ID == playerID {
			idx = i
			break
		}
	}
	if idx == -1 {
		return game.HostID, false
	}
	game.Players = append(game.Players[:idx], game.Players[idx+1:]...)
	if game.HostID == playerID {
		game.HostID = ""
		if len(game.Players) > 0 {
			game.HostID = game.Players[0].ID
		}
	}
	return game.HostID, true
}

// RosterSnapshot builds the base connect/resnapshot view for a Game (ADR 0002). Per-recipient
// filtering (secret Entry, author-private submissions) is applied in scopeSnapshot (scoping.go).
func (r *Registry) RosterSnapshot(gameID string) (snapshotPayload, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return snapshotPayload{}, false
	}
	players := make([]rosterPlayer, 0, len(game.Players))
	for _, player := range game.Players {
		players = append(players, rosterPlayer{ID: player.ID, Nickname: player.Nickname, IsHost: game.HostID == player.ID})
	}
	return snapshotPayload{ID: game.ID, JoinCode: game.JoinCode, Stage: game.Stage.String(), Players: players}, true
}

// RecordProgress bumps a Game's no-progress clock to now. Gameplay calls this on every
// progress event (turn started, Entry guessed, turn ended, round advanced — see CLAUDE.md)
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
	rejoinTokenLen   = 32
)

// newJoinCode returns a short, human-shareable join code.
func newJoinCode() string {
	return randString(joinCodeAlphabet, joinCodeLength)
}

// newID returns an opaque, hard-to-guess game identifier.
func newID() string {
	return randString(idAlphabet, idLength)
}

// newPlayerID returns an opaque identifier for a Player within a Game. It shares the game-ID
// generator so the two never drift in entropy or alphabet.
func newPlayerID() string {
	return newID()
}

// newRejoinToken returns a long, secret token a client stores to reclaim its seat. The token
// is issued in this slice and honored in issue 02.
func newRejoinToken() string {
	return randString(idAlphabet, rejoinTokenLen)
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
