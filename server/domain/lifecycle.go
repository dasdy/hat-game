// Game creation and Configuration-stage roster scaffolding (ADR 0006, 0007).
// Owns: the tunable bounds a lobby is validated against, the free-text validators, the
// roster-lock start guard, and the Team deal. Mirrors web/src/local/engine/lifecycle.ts.
//
// The bounds here are the single source of truth for the client too: TestLobbyBoundsTSInSync
// (lobbybounds_test.go) generates web/src/game/lobbyBounds.ts from them, so a bound changed here
// and not regenerated fails the build rather than drifting silently (issue 24).

package domain

import (
	"fmt"
	"slices"
	"strings"
	"time"
)

const (
	MaxTeamNameLen      = 24
	teamNameInvalidCode = "NAME_INVALID"
	MinTeams            = 2
	MaxTeams            = 6
	MinPlayersPerTeam   = 2

	MinEntriesPerPlayer     = 3
	MaxEntriesPerPlayer     = 10
	DefaultEntriesPerPlayer = 5

	// DefaultTurnDuration is the timed window for one Turn (CONTEXT.md default 60s).
	DefaultTurnDuration = 60 * time.Second
	// minTurnDuration allows short durations in automated tests while keeping a sensible floor.
	minTurnDuration = time.Second
	// maxTurnDuration matches the upper lobby bound planned in issue 08.
	maxTurnDuration = 120 * time.Second
	// LobbyMinTurnDurationSec is the Host-configurable floor during Configuration (issue 08).
	LobbyMinTurnDurationSec = 30
	// LobbyMaxTurnDurationSec is the Host-configurable ceiling during Configuration (issue 08).
	LobbyMaxTurnDurationSec = 120
	// turnDurationStepSec is the step size for lobby turn-length controls (issue 08).
	turnDurationStepSec = 15

	DefaultIntermissionDuration = 8 * time.Second
	minIntermissionDuration     = time.Second
	maxIntermissionDuration     = 30 * time.Second

	DefaultRecapDuration = 60 * time.Second
	minRecapDuration     = time.Second
	maxRecapDuration     = 120 * time.Second

	SettingsBoundsCode = "SETTINGS_BOUNDS"
)

// GameParams optional per-Game timing overrides applied at creation. Zero values pick defaults.
type GameParams struct {
	TurnDuration         time.Duration
	IntermissionDuration time.Duration
	RecapDuration        time.Duration
}

func NormalizeGameParams(params GameParams) (GameParams, error) {
	turn := params.TurnDuration
	if turn == 0 {
		turn = DefaultTurnDuration
	} else if turn < minTurnDuration || turn > maxTurnDuration {
		return GameParams{}, CommandError{Code: SettingsBoundsCode}
	}
	intermission := params.IntermissionDuration
	if intermission == 0 {
		intermission = DefaultIntermissionDuration
	} else if intermission < minIntermissionDuration || intermission > maxIntermissionDuration {
		return GameParams{}, CommandError{Code: SettingsBoundsCode}
	}
	recap := params.RecapDuration
	if recap == 0 {
		recap = DefaultRecapDuration
	} else if recap < minRecapDuration || recap > maxRecapDuration {
		return GameParams{}, CommandError{Code: SettingsBoundsCode}
	}
	return GameParams{TurnDuration: turn, IntermissionDuration: intermission, RecapDuration: recap}, nil
}

// GameParamsFromSeconds converts optional second counts from the create API into GameParams.
func GameParamsFromSeconds(turnSec, intermissionSec *int) (GameParams, error) {
	var params GameParams
	if turnSec != nil {
		if *turnSec <= 0 {
			return GameParams{}, CommandError{Code: SettingsBoundsCode}
		}
		params.TurnDuration = time.Duration(*turnSec) * time.Second
	}
	if intermissionSec != nil {
		if *intermissionSec <= 0 {
			return GameParams{}, CommandError{Code: SettingsBoundsCode}
		}
		params.IntermissionDuration = time.Duration(*intermissionSec) * time.Second
	}
	return NormalizeGameParams(params)
}

// NextDefaultTeamName returns the lowest "Team N" (N >= 1) not already taken, so an auto-named
// Team never collides with an existing one after earlier Teams have been removed (len()+1 would).
func (g *Game) NextDefaultTeamName() string {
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

func (g *Game) RequireTeam(teamID string) error {
	if g.TeamByID(teamID) == nil {
		return CommandError{Code: "TEAM_NOT_FOUND"}
	}
	return nil
}

func ValidateTeamName(name string) (string, error) {
	return ValidateMaxLenText(name, MaxTeamNameLen, teamNameInvalidCode)
}

// CanLockRoster reports whether the roster meets the start guard for the current Play format.
func (g *Game) CanLockRoster() bool {
	if g.PlayFormat == PlayFormatFreeForAll {
		return len(g.Players) >= MinPlayersPerTeam
	}
	if len(g.Teams) < MinTeams {
		return false
	}
	for _, p := range g.Players {
		if p.TeamID == "" || g.TeamByID(p.TeamID) == nil {
			return false
		}
	}
	for _, team := range g.Teams {
		if g.TeamPlayerCount(team.ID) < MinPlayersPerTeam {
			return false
		}
	}
	return true
}

func (g *Game) RequireTeamsFormat() error {
	if g.PlayFormat != PlayFormatTeams {
		return CommandError{Code: NotTeamsFormatCode}
	}
	return nil
}

func ValidateEntriesPerPlayer(n int) error {
	if n < MinEntriesPerPlayer || n > MaxEntriesPerPlayer {
		return CommandError{Code: SettingsBoundsCode}
	}
	return nil
}

// ValidateLobbyTurnDuration rejects turn lengths outside the lobby bounds or off the 15s step.
func ValidateLobbyTurnDuration(d time.Duration) error {
	sec := int(d.Seconds())
	if sec < LobbyMinTurnDurationSec || sec > LobbyMaxTurnDurationSec {
		return CommandError{Code: SettingsBoundsCode}
	}
	if sec%turnDurationStepSec != 0 {
		return CommandError{Code: SettingsBoundsCode}
	}
	return nil
}

// TeamAssignment is where one Player landed after a bulk roster change (issue 96). The Team
// travels out of the domain call with the Player because the caller broadcasts after releasing
// the registry lock and must not read Game fields back through the live pointer.
// An empty TeamID means the Bench.
type TeamAssignment struct {
	PlayerID string
	TeamID   string
}

// DealAssignments re-rolls every Player onto a Team, round-robin. It shuffles the Team list and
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
func (g *Game) DealAssignments(shuffle func(n int, swap func(i, j int))) []TeamAssignment {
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
	var changed []TeamAssignment
	for _, player := range g.Players {
		teamID := dealt[player.ID]
		if player.TeamID == teamID {
			continue
		}
		player.TeamID = teamID
		changed = append(changed, TeamAssignment{PlayerID: player.ID, TeamID: teamID})
	}
	return changed
}

// ClearAssignments returns every Player to the Bench, reporting the Players that actually moved.
func (g *Game) ClearAssignments() []TeamAssignment {
	var changed []TeamAssignment
	for _, player := range g.Players {
		if player.TeamID == "" {
			continue
		}
		player.TeamID = ""
		changed = append(changed, TeamAssignment{PlayerID: player.ID})
	}
	return changed
}

// ResetAssignments clears every Team assignment during Configuration (issue 96), returning the
// Players who moved so the caller can fan out one playerTeamChanged each.

const (
	maxNicknameLen      = 24
	nicknameInvalidCode = "NICKNAME_INVALID"
)

// ValidateNickname trims a submitted name and rejects empty or over-length values with the
// stable NICKNAME_INVALID code. Shared by join, add-player, and rename-player paths.
func ValidateNickname(nickname string) (string, error) {
	return ValidateMaxLenText(nickname, maxNicknameLen, nicknameInvalidCode)
}

const (
	MaxEntryLen      = 100
	EntryInvalidCode = "ENTRY_INVALID"
)

// ValidateMaxLenText trims free-text player input and rejects empty or over-length values,
// returning the given stable error code (ADR 0004) on failure. Shared by the nickname, Entry,
// and Team-name validators so the trim + rune-length rule lives in one place.
func ValidateMaxLenText(text string, maxLen int, code string) (string, error) {
	trimmed := strings.TrimSpace(text)
	if trimmed == "" || len([]rune(trimmed)) > maxLen {
		return "", CommandError{Code: code}
	}
	return trimmed, nil
}
