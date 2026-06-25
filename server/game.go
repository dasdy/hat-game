package main

import (
	"crypto/rand"
	"fmt"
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
// (ADR 0001): a server restart drops every Game.
type Game struct {
	ID       string
	JoinCode string
	Stage    Stage

	// Players is the lobby roster, in join order. A seat survives a dropped WebSocket: the
	// Player stays in the roster marked disconnected (identity, team, score held) and is
	// reclaimed by its rejoin token, or — for the Host — handed off once the grace window
	// expires (Disconnect, Join reclaim, SweepGrace).
	Players []*Player
	// Teams are the named groups Players join during Configuration. Frozen when the roster
	// locks (LockRoster).
	Teams []Team
	// HostID is the ID of the Host Player (the creator, or the first to join), or "" when
	// no Player is present. The Host has lobby authority; the role passes to the next
	// connected Player only after the Host's grace window expires (SweepGrace).
	HostID string

	// CreatedAt drives the pre-play reaper (must reach Play within 15 minutes).
	CreatedAt time.Time
	// LastProgressAt drives the in-play no-progress reaper (5 minutes). It is set at
	// creation and bumped by every progress event via Registry.RecordProgress.
	LastProgressAt time.Time

	// EntriesPerPlayer is how many Entries each Player may author during Submission (issue 08
	// makes this Host-configurable; default 5 here).
	EntriesPerPlayer int
	// Submissions holds author-private Entry drafts keyed by Player ID during Submission.
	Submissions map[string][]entryDraft
	// Hat is the sealed, anonymized pool of Entries built when Play starts (partial seal).
	Hat []hatEntry
}

// entryDraft is an author-private Entry before the Hat is sealed.
type entryDraft struct {
	ID   string
	Text string
}

// hatEntry is an anonymized Entry in the Hat — authorship is never exposed on the wire.
type hatEntry struct {
	ID   string
	Text string
}

// entryWire is the JSON view of an author-private Entry sent only to its author.
type entryWire struct {
	ID   string `json:"id"`
	Text string `json:"text"`
}

// submissionPlayerWire reports one Player's submission progress without leaking Entry text.
type submissionPlayerWire struct {
	PlayerID string `json:"playerId"`
	Count    int    `json:"count"`
	Done     bool   `json:"done"`
}

// submissionProgressWire is the roster-wide submission progress view (no Entry text).
type submissionProgressWire struct {
	DoneCount    int                    `json:"doneCount"`
	TotalPlayers int                    `json:"totalPlayers"`
	Players      []submissionPlayerWire `json:"players"`
}

// Team is a named group of Players that takes turns and accumulates a score (CONTEXT.md).
type Team struct {
	ID   string
	Name string
}

// Player is a participant identified by a nickname (CONTEXT.md). RejoinToken is issued on join,
// stored client-side, and presented to reclaim the seat after a drop. Connected is false while
// the seat is held without a live WebSocket; DisconnectedAt timestamps the drop and is only
// meaningful while !Connected (it drives the Host grace window in SweepGrace).
type Player struct {
	ID             string
	Nickname       string
	RejoinToken    string
	TeamID         string // "" until the Player picks or is assigned a Team
	Connected      bool
	DisconnectedAt time.Time
}

// rosterPlayer is the JSON view of a Player sent to clients. The secret RejoinToken is never
// part of the roster — it is relayed once, privately, in the welcome ack (see ws.go).
type rosterPlayer struct {
	ID        string `json:"id"`
	Nickname  string `json:"nickname"`
	TeamID    string `json:"teamId"`
	IsHost    bool   `json:"isHost"`
	Connected bool   `json:"connected"`
}

// teamWire is the JSON view of a Team sent to clients.
type teamWire struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// rosterView builds the wire view of a Player against a Game's current Host.
func (g *Game) rosterView(player *Player) rosterPlayer {
	return rosterPlayer{
		ID:        player.ID,
		Nickname:  player.Nickname,
		TeamID:    player.TeamID,
		IsHost:    g.HostID == player.ID,
		Connected: player.Connected,
	}
}

func (g *Game) teamWire(t Team) teamWire {
	return teamWire(t)
}

func (g *Game) teamsWire() []teamWire {
	out := make([]teamWire, 0, len(g.Teams))
	for _, team := range g.Teams {
		out = append(out, g.teamWire(team))
	}
	return out
}

// teamByID returns the Team with the given ID, or nil.
func (g *Game) teamByID(id string) *Team {
	for i := range g.Teams {
		if g.Teams[i].ID == id {
			return &g.Teams[i]
		}
	}
	return nil
}

// teamPlayerCount returns how many roster seats belong to teamID.
func (g *Game) teamPlayerCount(teamID string) int {
	count := 0
	for _, player := range g.Players {
		if player.TeamID == teamID {
			count++
		}
	}
	return count
}

// playerByID returns the Player with the given ID, or nil.
func (g *Game) playerByID(id string) *Player {
	for _, p := range g.Players {
		if p.ID == id {
			return p
		}
	}
	return nil
}

// playerByToken returns the Player holding the given rejoin token, or nil.
func (g *Game) playerByToken(token string) *Player {
	for _, p := range g.Players {
		if p.RejoinToken == token {
			return p
		}
	}
	return nil
}

// firstConnectedPlayer returns the earliest-joined Player with a live connection, or nil when
// every seat is currently held-but-disconnected.
func (g *Game) firstConnectedPlayer() *Player {
	for _, p := range g.Players {
		if p.Connected {
			return p
		}
	}
	return nil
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
		Teams:          defaultTeams(),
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

const (
	maxNicknameLen          = 24
	maxTeamNameLen          = 24
	minTeams                = 2
	maxTeams                = 6
	minPlayersPerTeam       = 2
	defaultEntriesPerPlayer = 5
	maxEntryLen             = 100
)

func defaultTeams() []Team {
	return []Team{
		{ID: newTeamID(), Name: "Team 1"},
		{ID: newTeamID(), Name: "Team 2"},
	}
}

// nextDefaultTeamName returns the lowest "Team N" (N ≥ 1) not already taken, so an auto-named
// Team never collides with an existing one after earlier Teams have been removed (len()+1 would).
func (g *Game) nextDefaultTeamName() string {
	taken := make(map[string]struct{}, len(g.Teams))
	for _, team := range g.Teams {
		taken[team.Name] = struct{}{}
	}
	for n := 1; ; n++ {
		name := fmt.Sprintf("Team %d", n)
		if _, used := taken[name]; !used {
			return name
		}
	}
}

func (g *Game) requireTeam(teamID string) error {
	if g.teamByID(teamID) == nil {
		return commandError{Code: "TEAM_NOT_FOUND"}
	}
	return nil
}

func validateTeamName(name string) (string, error) {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" || len([]rune(trimmed)) > maxTeamNameLen {
		return "", commandError{Code: "NAME_INVALID"}
	}
	return trimmed, nil
}

// canLockRoster reports whether every Player is assigned and every Team has at least two.
func (g *Game) canLockRoster() bool {
	if len(g.Teams) < minTeams {
		return false
	}
	for _, p := range g.Players {
		if p.TeamID == "" || g.teamByID(p.TeamID) == nil {
			return false
		}
	}
	for _, team := range g.Teams {
		if g.teamPlayerCount(team.ID) < minPlayersPerTeam {
			return false
		}
	}
	return true
}

// PickTeam moves a Player onto a Team during Configuration (self-pick).
func (r *Registry) PickTeam(gameID, playerID, teamID string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return commandError{Code: "GAME_NOT_FOUND"}
	}
	if err := r.requireConfiguration(game); err != nil {
		return err
	}
	if game.playerByID(playerID) == nil {
		return commandError{Code: "PLAYER_NOT_FOUND"}
	}
	if err := game.requireTeam(teamID); err != nil {
		return err
	}
	game.playerByID(playerID).TeamID = teamID
	return nil
}

// AssignTeam moves any Player onto a Team during Configuration (Host override).
func (r *Registry) AssignTeam(gameID, playerID, teamID string) error {
	return r.PickTeam(gameID, playerID, teamID)
}

// RenameTeam changes a Team's display name during Configuration.
func (r *Registry) RenameTeam(gameID, teamID, name string) (string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return "", commandError{Code: "GAME_NOT_FOUND"}
	}
	if err := r.requireConfiguration(game); err != nil {
		return "", err
	}
	team := game.teamByID(teamID)
	if team == nil {
		return "", commandError{Code: "TEAM_NOT_FOUND"}
	}
	validName, err := validateTeamName(name)
	if err != nil {
		return "", err
	}
	team.Name = validName
	return validName, nil
}

// AddTeam appends an empty Team during Configuration.
func (r *Registry) AddTeam(gameID, name string) (teamWire, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return teamWire{}, commandError{Code: "GAME_NOT_FOUND"}
	}
	if err := r.requireConfiguration(game); err != nil {
		return teamWire{}, err
	}
	if len(game.Teams) >= maxTeams {
		return teamWire{}, commandError{Code: "TEAM_BOUNDS"}
	}
	teamName := strings.TrimSpace(name)
	if teamName == "" {
		teamName = game.nextDefaultTeamName()
	} else {
		validName, err := validateTeamName(name)
		if err != nil {
			return teamWire{}, err
		}
		teamName = validName
	}
	team := Team{ID: newTeamID(), Name: teamName}
	game.Teams = append(game.Teams, team)
	return game.teamWire(team), nil
}

// RemoveTeam deletes an empty Team during Configuration.
func (r *Registry) RemoveTeam(gameID, teamID string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return commandError{Code: "GAME_NOT_FOUND"}
	}
	if err := r.requireConfiguration(game); err != nil {
		return err
	}
	if len(game.Teams) <= minTeams {
		return commandError{Code: "TEAM_BOUNDS"}
	}
	if game.teamByID(teamID) == nil {
		return commandError{Code: "TEAM_NOT_FOUND"}
	}
	if game.teamPlayerCount(teamID) > 0 {
		return commandError{Code: "TEAM_NOT_EMPTY"}
	}
	filtered := game.Teams[:0]
	for _, team := range game.Teams {
		if team.ID != teamID {
			filtered = append(filtered, team)
		}
	}
	game.Teams = filtered
	return nil
}

// LockRoster advances a Game from Configuration to Submission when every Team is ready. It
// returns the new stage and the per-player Entry quota so the stageChanged broadcast can carry
// the quota immediately, sparing clients a transient "0 entries" view until the next snapshot.
func (r *Registry) LockRoster(gameID string) (string, int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return "", 0, commandError{Code: "GAME_NOT_FOUND"}
	}
	if err := r.requireConfiguration(game); err != nil {
		return "", 0, err
	}
	if !game.canLockRoster() {
		return "", 0, commandError{Code: "ROSTER_NOT_READY"}
	}
	game.Stage = StageSubmission
	game.EntriesPerPlayer = defaultEntriesPerPlayer
	if game.Submissions == nil {
		game.Submissions = make(map[string][]entryDraft)
	}
	game.LastProgressAt = r.now()
	return game.Stage.String(), game.EntriesPerPlayer, nil
}

// submitEntryResult is returned after a successful SubmitEntry.
type submitEntryResult struct {
	EntryID string
	Count   int
	Done    bool
}

// SubmitEntry appends one author-private Entry during Submission.
func (r *Registry) SubmitEntry(gameID, playerID, text string) (submitEntryResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return submitEntryResult{}, commandError{Code: "GAME_NOT_FOUND"}
	}
	if game.Stage != StageSubmission {
		return submitEntryResult{}, commandError{Code: "WRONG_STAGE"}
	}
	if game.playerByID(playerID) == nil {
		return submitEntryResult{}, commandError{Code: "PLAYER_NOT_FOUND"}
	}
	trimmed := strings.TrimSpace(text)
	if trimmed == "" || len([]rune(trimmed)) > maxEntryLen {
		return submitEntryResult{}, commandError{Code: "ENTRY_INVALID"}
	}
	drafts := game.Submissions[playerID]
	if len(drafts) >= game.EntriesPerPlayer {
		return submitEntryResult{}, commandError{Code: "ENTRY_LIMIT"}
	}
	entry := entryDraft{ID: newEntryID(), Text: trimmed}
	game.Submissions[playerID] = append(drafts, entry)
	count := len(game.Submissions[playerID])
	return submitEntryResult{
		EntryID: entry.ID,
		Count:   count,
		Done:    count >= game.EntriesPerPlayer,
	}, nil
}

// StartPlay seals the Hat with whatever Entries exist (partial seal) and advances to Play.
func (r *Registry) StartPlay(gameID string) (string, int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return "", 0, commandError{Code: "GAME_NOT_FOUND"}
	}
	if game.Stage != StageSubmission {
		return "", 0, commandError{Code: "WRONG_STAGE"}
	}
	hat := make([]hatEntry, 0)
	for _, player := range game.Players {
		for _, draft := range game.Submissions[player.ID] {
			hat = append(hat, hatEntry{ID: newEntryID(), Text: draft.Text})
		}
	}
	game.Hat = hat
	game.Stage = StagePlay
	game.LastProgressAt = r.now()
	return game.Stage.String(), len(hat), nil
}

func (g *Game) submissionProgressWire() submissionProgressWire {
	players := make([]submissionPlayerWire, 0, len(g.Players))
	doneCount := 0
	for _, player := range g.Players {
		count := len(g.Submissions[player.ID])
		done := count >= g.EntriesPerPlayer
		if done {
			doneCount++
		}
		players = append(players, submissionPlayerWire{
			PlayerID: player.ID,
			Count:    count,
			Done:     done,
		})
	}
	return submissionProgressWire{
		DoneCount:    doneCount,
		TotalPlayers: len(g.Players),
		Players:      players,
	}
}

func (g *Game) myEntriesWire(playerID string) []entryWire {
	drafts := g.Submissions[playerID]
	out := make([]entryWire, 0, len(drafts))
	for _, draft := range drafts {
		out = append(out, entryWire(draft))
	}
	return out
}

// joinResult is everything a successful Join produces: the Player's roster view (to broadcast),
// the rejoin token (to relay privately), and the Game's current Host ID. Reconnected is true
// when the join reclaimed a held seat rather than creating a new one.
type joinResult struct {
	Player      rosterPlayer
	Token       string
	HostID      string
	Reconnected bool
}

// Join seats a client in a Game's lobby. A rejoinToken that matches a held seat reclaims it —
// in any stage, since reconnect is the same snapshot-then-stream path as first connect
// (ADR 0002), not a special case — preserving identity, team, and score. Otherwise it is a
// fresh seat: the first Player to join becomes the Host, and new seats are only valid in the
// Configuration stage. Every rejection is a stable commandError code the client translates
// (ADR 0004).
func (r *Registry) Join(gameID, nickname, rejoinToken string) (joinResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return joinResult{}, commandError{Code: "GAME_NOT_FOUND"}
	}

	// Reclaim path: a matching token restores the existing seat. Only the disconnected mark is
	// cleared; the Host title is not restored here — a Host who returns after the grace window
	// has already lost it to SweepGrace, and comes back as an ordinary connected Player.
	if rejoinToken != "" {
		if player := game.playerByToken(rejoinToken); player != nil {
			player.Connected = true
			player.DisconnectedAt = time.Time{}
			return joinResult{
				Player:      game.rosterView(player),
				Token:       player.RejoinToken,
				HostID:      game.HostID,
				Reconnected: true,
			}, nil
		}
	}

	name := strings.TrimSpace(nickname)
	if name == "" || len([]rune(name)) > maxNicknameLen {
		return joinResult{}, commandError{Code: "NICKNAME_INVALID"}
	}
	if game.Stage != StageConfiguration {
		return joinResult{}, commandError{Code: "WRONG_STAGE"}
	}

	player := &Player{ID: newPlayerID(), Nickname: name, RejoinToken: newRejoinToken(), Connected: true}
	game.Players = append(game.Players, player)
	if game.HostID == "" {
		game.HostID = player.ID
	}
	return joinResult{
		Player: game.rosterView(player),
		Token:  player.RejoinToken,
		HostID: game.HostID,
	}, nil
}

// Disconnect marks a Player's seat as held-but-disconnected without removing it: identity,
// team, and score are preserved, and the seat is reclaimed by Join or — for the Host — handed
// off by SweepGrace once the grace window lapses. The Host title is left untouched here so a
// quick reconnect retains it. It reports whether a connected seat was actually marked, so the
// caller only broadcasts a real state change. A second Disconnect of the same seat is a no-op.
func (r *Registry) Disconnect(gameID, playerID string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return false
	}
	player := game.playerByID(playerID)
	if player == nil || !player.Connected {
		return false
	}
	player.Connected = false
	player.DisconnectedAt = r.now()
	return true
}

// hostChange records that a Game's Host role moved to a new connected Player. SweepGrace
// returns these so the caller (the reaper) can broadcast the transfer.
type hostChange struct {
	GameID string
	HostID string
}

// SweepGrace hands off any Host whose grace window has lapsed to the earliest-joined connected
// Player. A Host still within grace, or one with no connected successor to take the role, is
// left in place. It returns one hostChange per Game whose Host actually moved.
func (r *Registry) SweepGrace(now time.Time) []hostChange {
	r.mu.Lock()
	defer r.mu.Unlock()
	var changes = make([]hostChange, 0, len(r.games))
	for _, game := range r.games {
		host := game.playerByID(game.HostID)
		if host == nil || host.Connected {
			continue
		}
		if now.Sub(host.DisconnectedAt) <= graceWindow {
			continue // still within grace — the Host may yet reconnect and keep the role
		}
		successor := game.firstConnectedPlayer()
		if successor == nil {
			continue // nobody connected to take over; leave the role with the absent Host
		}
		game.HostID = successor.ID
		changes = append(changes, hostChange{GameID: game.ID, HostID: game.HostID})
	}
	return changes
}

// ScopedSnapshot builds the per-recipient connect/resnapshot view under the registry lock, so the
// live Game (Stage, Submissions) is never read while another command mutates it. Building the base
// roster (buildSnapshot) and applying the per-recipient overlay (scopeSnapshot) must share one
// lock hold; doing them separately reintroduces the race a hub-side scopeSnapshot would create.
func (r *Registry) ScopedSnapshot(gameID, recipientPlayerID string) (snapshotPayload, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return snapshotPayload{}, false
	}
	return scopeSnapshot(game.buildSnapshot(), game, recipientPlayerID), true
}

// ScopeOf captures the immutable scoping state an event fan-out needs, under the registry lock,
// so the hub never reads the live Game during a broadcast (ADR 0002). It returns false for an
// unknown Game.
func (r *Registry) ScopeOf(gameID string) (gameScope, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return gameScope{}, false
	}
	return gameScope{stage: game.Stage}, true
}

// buildSnapshot assembles the base roster view. The caller must hold the registry lock.
func (g *Game) buildSnapshot() snapshotPayload {
	players := make([]rosterPlayer, 0, len(g.Players))
	for _, player := range g.Players {
		players = append(players, g.rosterView(player))
	}
	return snapshotPayload{
		ID:                 g.ID,
		JoinCode:           g.JoinCode,
		Stage:              g.Stage.String(),
		HostID:             g.HostID,
		Teams:              g.teamsWire(),
		Players:            players,
		EntriesPerPlayer:   g.entriesPerPlayerForSnapshot(),
		SubmissionProgress: g.submissionProgressForSnapshot(),
		HatSize:            len(g.Hat),
	}
}

func (g *Game) entriesPerPlayerForSnapshot() int {
	if g.Stage == StageConfiguration {
		return 0
	}
	return g.EntriesPerPlayer
}

func (g *Game) submissionProgressForSnapshot() *submissionProgressWire {
	if g.Stage != StageSubmission {
		return nil
	}
	progress := g.submissionProgressWire()
	return &progress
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

func (r *Registry) requireConfiguration(game *Game) error {
	if game.Stage != StageConfiguration {
		return commandError{Code: "WRONG_STAGE"}
	}
	return nil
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

// newTeamID returns an opaque identifier for a Team within a Game.
func newTeamID() string {
	return newID()
}

// newEntryID returns an opaque identifier for an Entry within a Game.
func newEntryID() string {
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
