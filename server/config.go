package main

import (
	"fmt"
	"strings"
	"time"
)

const (
	maxTeamNameLen    = 24
	minTeams          = 2
	maxTeams          = 6
	minPlayersPerTeam = 2

	// defaultTurnDuration is the timed window for one Turn (CONTEXT.md default 60s).
	defaultTurnDuration = 60 * time.Second
	// minTurnDuration allows short durations in automated tests while keeping a sensible floor.
	minTurnDuration = time.Second
	// maxTurnDuration matches the upper lobby bound planned in issue 08.
	maxTurnDuration = 120 * time.Second

	defaultIntermissionDuration = 8 * time.Second
	minIntermissionDuration     = time.Second
	maxIntermissionDuration     = 30 * time.Second

	settingsBoundsCode = "SETTINGS_BOUNDS"
)

// GameParams optional per-Game timing overrides applied at creation. Zero values pick defaults.
type GameParams struct {
	TurnDuration         time.Duration
	IntermissionDuration time.Duration
}

// normalizeGameParams fills defaults and rejects explicit out-of-bounds overrides.
func normalizeGameParams(params GameParams) (GameParams, error) {
	turn := params.TurnDuration
	if turn == 0 {
		turn = defaultTurnDuration
	} else if turn < minTurnDuration || turn > maxTurnDuration {
		return GameParams{}, commandError{Code: settingsBoundsCode}
	}
	intermission := params.IntermissionDuration
	if intermission == 0 {
		intermission = defaultIntermissionDuration
	} else if intermission < minIntermissionDuration || intermission > maxIntermissionDuration {
		return GameParams{}, commandError{Code: settingsBoundsCode}
	}
	return GameParams{TurnDuration: turn, IntermissionDuration: intermission}, nil
}

// gameParamsFromSeconds converts optional second counts from the create API into GameParams.
func gameParamsFromSeconds(turnSec, intermissionSec *int) (GameParams, error) {
	var params GameParams
	if turnSec != nil {
		if *turnSec <= 0 {
			return GameParams{}, commandError{Code: settingsBoundsCode}
		}
		params.TurnDuration = time.Duration(*turnSec) * time.Second
	}
	if intermissionSec != nil {
		if *intermissionSec <= 0 {
			return GameParams{}, commandError{Code: settingsBoundsCode}
		}
		params.IntermissionDuration = time.Duration(*intermissionSec) * time.Second
	}
	return normalizeGameParams(params)
}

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

const defaultEntriesPerPlayer = 5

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
