package main

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/dasdy/hat-game/server/internal/logging"
)

const (
	maxTeamNameLen      = 24
	teamNameInvalidCode = "NAME_INVALID"
	minTeams            = 2
	maxTeams            = 6
	minPlayersPerTeam   = 2

	minEntriesPerPlayer     = 3
	maxEntriesPerPlayer     = 10
	defaultEntriesPerPlayer = 5

	// defaultTurnDuration is the timed window for one Turn (CONTEXT.md default 60s).
	defaultTurnDuration = 60 * time.Second
	// minTurnDuration allows short durations in automated tests while keeping a sensible floor.
	minTurnDuration = time.Second
	// maxTurnDuration matches the upper lobby bound planned in issue 08.
	maxTurnDuration = 120 * time.Second
	// lobbyMinTurnDurationSec is the Host-configurable floor during Configuration (issue 08).
	lobbyMinTurnDurationSec = 30
	// lobbyMaxTurnDurationSec is the Host-configurable ceiling during Configuration (issue 08).
	lobbyMaxTurnDurationSec = 120
	// turnDurationStepSec is the step size for lobby turn-length controls (issue 08).
	turnDurationStepSec = 15

	defaultIntermissionDuration = 8 * time.Second
	minIntermissionDuration     = time.Second
	maxIntermissionDuration     = 30 * time.Second

	defaultRecapDuration = 60 * time.Second
	minRecapDuration     = time.Second
	maxRecapDuration     = 120 * time.Second

	settingsBoundsCode = "SETTINGS_BOUNDS"
)

// GameParams optional per-Game timing overrides applied at creation. Zero values pick defaults.
type GameParams struct {
	TurnDuration         time.Duration
	IntermissionDuration time.Duration
	RecapDuration        time.Duration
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
	recap := params.RecapDuration
	if recap == 0 {
		recap = defaultRecapDuration
	} else if recap < minRecapDuration || recap > maxRecapDuration {
		return GameParams{}, commandError{Code: settingsBoundsCode}
	}
	return GameParams{TurnDuration: turn, IntermissionDuration: intermission, RecapDuration: recap}, nil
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
	return validateMaxLenText(name, maxTeamNameLen, teamNameInvalidCode)
}

// canLockRoster reports whether the roster meets the start guard for the current Play format.
func (g *Game) canLockRoster() bool {
	if g.PlayFormat == PlayFormatFreeForAll {
		return len(g.Players) >= minPlayersPerTeam
	}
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

func (g *Game) requireTeamsFormat() error {
	if g.PlayFormat != PlayFormatTeams {
		return commandError{Code: notTeamsFormatCode}
	}
	return nil
}

// PickTeam moves a Player onto a Team during Configuration (self-pick).
func (r *Registry) PickTeam(gameID, playerID, teamID string) error {
	return r.mutateLockedVoid(gameID, func(game *Game) error {
		if game.playerByID(playerID) == nil {
			return commandError{Code: "PLAYER_NOT_FOUND"}
		}
		if err := game.requireTeam(teamID); err != nil {
			return err
		}
		game.playerByID(playerID).TeamID = teamID
		return nil
	}, guardConfiguration, guardTeamsFormat)
}

// AssignTeam moves any Player onto a Team during Configuration (Host override).
func (r *Registry) AssignTeam(gameID, playerID, teamID string) error {
	return r.PickTeam(gameID, playerID, teamID)
}

// RenameTeam changes a Team's display name during Configuration.
func (r *Registry) RenameTeam(gameID, teamID, name string) (string, error) {
	return mutateLocked(r, gameID, func(game *Game) (string, error) {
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
	}, guardConfiguration, guardTeamsFormat)
}

// AddTeam appends an empty Team during Configuration.
func (r *Registry) AddTeam(gameID, name string) (teamWire, error) {
	return mutateLocked(r, gameID, func(game *Game) (teamWire, error) {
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
	}, guardConfiguration, guardTeamsFormat)
}

// RemoveTeam deletes an empty Team during Configuration.
func (r *Registry) RemoveTeam(gameID, teamID string) error {
	return r.mutateLockedVoid(gameID, func(game *Game) error {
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
	}, guardConfiguration, guardTeamsFormat)
}

// validateEntriesPerPlayer rejects out-of-bounds Entry quotas (issue 08).
func validateEntriesPerPlayer(n int) error {
	if n < minEntriesPerPlayer || n > maxEntriesPerPlayer {
		return commandError{Code: settingsBoundsCode}
	}
	return nil
}

// validateLobbyTurnDuration rejects turn lengths outside the lobby bounds or off the 15s step.
func validateLobbyTurnDuration(d time.Duration) error {
	sec := int(d.Seconds())
	if sec < lobbyMinTurnDurationSec || sec > lobbyMaxTurnDurationSec {
		return commandError{Code: settingsBoundsCode}
	}
	if sec%turnDurationStepSec != 0 {
		return commandError{Code: settingsBoundsCode}
	}
	return nil
}

// settingsWire is the lobby settings payload broadcast on change and frozen at roster lock.
type settingsWire struct {
	EntriesPerPlayer int    `json:"entriesPerPlayer"`
	TurnDurationSec  int    `json:"turnDurationSec"`
	PlayFormat       string `json:"playFormat"`
	Round2Mode       string `json:"round2Mode"`
	PenaltyMode      string `json:"penaltyMode"`
}

func (g *Game) settingsWire() settingsWire {
	return settingsWire{
		EntriesPerPlayer: g.EntriesPerPlayer,
		TurnDurationSec:  int(g.TurnDuration.Seconds()),
		PlayFormat:       g.PlayFormat.String(),
		Round2Mode:       g.Round2Mode.String(),
		PenaltyMode:      g.PenaltyMode.String(),
	}
}

// setPlayFormatResult carries the updated settings and any Players whose Team assignment was
// cleared when switching to Free-for-all (for playerTeamChanged fan-out).
type setPlayFormatResult struct {
	Settings settingsWire
	Cleared  []teamAssignment
}

// SetPlayFormat changes the Play format during Configuration (issue 16, ADR 0008).
func (r *Registry) SetPlayFormat(gameID, format string) (setPlayFormatResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (setPlayFormatResult, error) {
		next, err := parsePlayFormat(format)
		if err != nil {
			return setPlayFormatResult{}, err
		}
		if next == game.PlayFormat {
			return setPlayFormatResult{Settings: game.settingsWire()}, nil
		}
		// Switching to Free-for-all clears Team assignments so the flat roster carries no stale Teams;
		// the Teams themselves survive (RemoveTeam keeps the roster at >= minTeams), so switching back
		// to Teams just needs everyone to pick again — there is nothing to rebuild here.
		var cleared []teamAssignment
		if next == PlayFormatFreeForAll {
			cleared = game.clearAssignments()
		}
		game.PlayFormat = next
		return setPlayFormatResult{
			Settings: game.settingsWire(),
			Cleared:  cleared,
		}, nil
	}, guardConfiguration)
}

// UpdateSettings changes Host-configurable lobby knobs during Configuration (issues 08, 11).
func (r *Registry) UpdateSettings(
	gameID string,
	entriesPerPlayer *int,
	turnDurationSec *int,
	round2Mode *string,
	penaltyMode *string,
) (settingsWire, error) {
	return mutateLocked(r, gameID, func(game *Game) (settingsWire, error) {
		if entriesPerPlayer != nil {
			if err := validateEntriesPerPlayer(*entriesPerPlayer); err != nil {
				return settingsWire{}, err
			}
			game.EntriesPerPlayer = *entriesPerPlayer
		}
		if turnDurationSec != nil {
			if *turnDurationSec <= 0 {
				return settingsWire{}, commandError{Code: settingsBoundsCode}
			}
			d := time.Duration(*turnDurationSec) * time.Second
			if err := validateLobbyTurnDuration(d); err != nil {
				return settingsWire{}, err
			}
			game.TurnDuration = d
		}
		if round2Mode != nil {
			mode, err := parseRound2Mode(*round2Mode)
			if err != nil {
				return settingsWire{}, err
			}
			game.Round2Mode = mode
		}
		if penaltyMode != nil {
			mode, err := parsePenaltyMode(*penaltyMode)
			if err != nil {
				return settingsWire{}, err
			}
			game.PenaltyMode = mode
		}
		return game.settingsWire(), nil
	}, guardConfiguration)
}

// LockRoster advances a Game from Configuration to Submission when every Team is ready. It
// returns the new stage and the per-player Entry quota so the stageChanged broadcast can carry
// the quota immediately, sparing clients a transient "0 entries" view until the next snapshot.
func (r *Registry) LockRoster(gameID string) (string, int, error) {
	type result struct {
		stage string
		quota int
	}
	out, err := mutateLocked(r, gameID, func(game *Game) (result, error) {
		if !game.canLockRoster() {
			return result{}, commandError{Code: "ROSTER_NOT_READY"}
		}
		from := game.Stage
		game.Stage = StageSubmission
		logging.StageChange(gameID, from.String(), StageSubmission.String())
		if game.EntriesPerPlayer == 0 {
			game.EntriesPerPlayer = defaultEntriesPerPlayer
		}
		if game.Submissions == nil {
			game.Submissions = make(map[string][]entryDraft)
		}
		game.LastProgressAt = r.now()
		return result{stage: game.Stage.String(), quota: game.EntriesPerPlayer}, nil
	}, guardConfiguration)
	return out.stage, out.quota, err
}

// teamAssignment is where one Player landed after a bulk roster change (issue 96). The Team
// travels out of the domain call with the Player because the caller broadcasts after releasing
// the registry lock and must not read Game fields back through the live pointer (registry.go).
// An empty TeamID means the Bench.
type teamAssignment struct {
	PlayerID string
	TeamID   string
}

// dealAssignments re-rolls every Player onto a Team, round-robin. It shuffles the Team list and
// the Player list through the injected seam (ADR 0015 — identity by default, so the core stays
// deterministic and tests pin a known permutation), then deals players[i] to teams[i%len(teams)].
// Team sizes therefore land at floor(|P|/|T|) or ceil(|P|/|T|) — a spread of at most one — and
// shuffling the Teams as well as the Players makes the |P| mod |T| oversized Teams uniformly
// random instead of always the ones earliest in roster order.
//
// Returns the Players whose Team actually changed, so the caller fans out one playerTeamChanged
// per real move and a re-deal that happens to reproduce a seat is silent.
// Startability is deliberately not checked here: canLockRoster owns that rule and already
// surfaces it on the blocked Start button.
func (g *Game) dealAssignments(shuffle func(n int, swap func(i, j int))) []teamAssignment {
	if len(g.Teams) == 0 {
		return nil
	}
	teamIDs := make([]string, len(g.Teams))
	for i, team := range g.Teams {
		teamIDs[i] = team.ID
	}
	shuffle(len(teamIDs), func(i, j int) {
		teamIDs[i], teamIDs[j] = teamIDs[j], teamIDs[i]
	})
	// Clone the slice, not the Players: the deal reorders who is dealt when, while still writing
	// TeamID through the live *Player pointers the roster holds.
	players := slices.Clone(g.Players)
	shuffle(len(players), func(i, j int) {
		players[i], players[j] = players[j], players[i]
	})
	dealt := make(map[string]string, len(players))
	for i, player := range players {
		dealt[player.ID] = teamIDs[i%len(teamIDs)]
	}
	// Report in roster order, not deal order, so both engines emit the same event sequence for the
	// same deal. The events are independent per Player, so order is cosmetic — but matching keeps
	// the cross-engine fixture honest.
	var changed []teamAssignment
	for _, player := range g.Players {
		teamID := dealt[player.ID]
		if player.TeamID == teamID {
			continue
		}
		player.TeamID = teamID
		changed = append(changed, teamAssignment{PlayerID: player.ID, TeamID: teamID})
	}
	return changed
}

// clearAssignments returns every Player to the Bench, reporting the Players that actually moved.
func (g *Game) clearAssignments() []teamAssignment {
	var changed []teamAssignment
	for _, player := range g.Players {
		if player.TeamID == "" {
			continue
		}
		player.TeamID = ""
		changed = append(changed, teamAssignment{PlayerID: player.ID})
	}
	return changed
}

// ResetAssignments clears every Team assignment during Configuration (issue 96), returning the
// Players who moved so the caller can fan out one playerTeamChanged each.
func (r *Registry) ResetAssignments(gameID string) ([]teamAssignment, error) {
	return mutateLocked(r, gameID, func(game *Game) ([]teamAssignment, error) {
		return game.clearAssignments(), nil
	}, guardConfiguration, guardTeamsFormat)
}

// ShuffleAssignments re-rolls all Players onto Teams during Configuration (issue 96), returning
// the Players who moved. It re-rolls everyone, not just the Bench: filling only the gaps cannot
// repair a pre-existing imbalance.
func (r *Registry) ShuffleAssignments(gameID string) ([]teamAssignment, error) {
	return mutateLocked(r, gameID, func(game *Game) ([]teamAssignment, error) {
		return game.dealAssignments(r.orderShuffle), nil
	}, guardConfiguration, guardTeamsFormat)
}
