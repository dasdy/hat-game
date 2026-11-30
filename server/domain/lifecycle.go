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

	// DefaultTurnDuration is the timed window for one Turn in every Round (CONTEXT.md default
	// 60s); each Round's value is tuned independently from there (issue 85).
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

// TurnDurations holds one Turn length per Round (issue 85): index 0 is Round 1. Each value is
// the full clock for its Round, not an override of a shared base.
type TurnDurations [TotalRounds]time.Duration

// DefaultTurnDurations gives every Round the default Turn length.
func DefaultTurnDurations() TurnDurations {
	return TurnDurations{DefaultTurnDuration, DefaultTurnDuration, DefaultTurnDuration}
}

// ForRound returns the Turn length for a 1-based Round. Out-of-range Rounds clamp to the
// nearest Round so a caller outside Play still gets a usable clock.
func (d TurnDurations) ForRound(round int) time.Duration {
	return d[min(max(round, 1), TotalRounds)-1]
}

// Seconds converts the per-Round lengths to whole seconds for the wire.
func (d TurnDurations) Seconds() [TotalRounds]int {
	var out [TotalRounds]int
	for i, v := range d {
		out[i] = int(v.Seconds())
	}
	return out
}

// GameParams optional per-Game timing overrides applied at creation. Zero values pick defaults;
// for TurnDurations that is decided per Round.
type GameParams struct {
	TurnDurations        TurnDurations
	IntermissionDuration time.Duration
	RecapDuration        time.Duration
}

func NormalizeGameParams(params GameParams) (GameParams, error) {
	turns := params.TurnDurations
	for i, turn := range turns {
		normalized, err := normalizeDuration(turn, DefaultTurnDuration, minTurnDuration, maxTurnDuration)
		if err != nil {
			return GameParams{}, err
		}
		turns[i] = normalized
	}
	intermission, err := normalizeDuration(params.IntermissionDuration,
		DefaultIntermissionDuration, minIntermissionDuration, maxIntermissionDuration)
	if err != nil {
		return GameParams{}, err
	}
	recap, err := normalizeDuration(params.RecapDuration, DefaultRecapDuration, minRecapDuration, maxRecapDuration)
	if err != nil {
		return GameParams{}, err
	}
	return GameParams{TurnDurations: turns, IntermissionDuration: intermission, RecapDuration: recap}, nil
}

// normalizeDuration picks def for a zero value and rejects anything outside [lo, hi].
func normalizeDuration(value, def, lo, hi time.Duration) (time.Duration, error) {
	if value == 0 {
		return def, nil
	}
	if value < lo || value > hi {
		return 0, CommandError{Code: SettingsBoundsCode}
	}
	return value, nil
}

// GameParamsFromSeconds converts optional second counts from the create API into GameParams.
// turnSecs, when set, carries one value per Round.
func GameParamsFromSeconds(turnSecs []int, intermissionSec *int) (GameParams, error) {
	var params GameParams
	if turnSecs != nil {
		if len(turnSecs) != TotalRounds {
			return GameParams{}, CommandError{Code: SettingsBoundsCode}
		}
		for i, sec := range turnSecs {
			if sec <= 0 {
				return GameParams{}, CommandError{Code: SettingsBoundsCode}
			}
			params.TurnDurations[i] = time.Duration(sec) * time.Second
		}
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

// LobbyTurnDurations validates the Host's per-Round Turn lengths (issue 85): exactly one value
// per Round, each inside the lobby bounds and on the 15s step. Any bad value rejects the whole
// set.
func LobbyTurnDurations(secs []int) (TurnDurations, error) {
	var out TurnDurations
	if len(secs) != TotalRounds {
		return out, CommandError{Code: SettingsBoundsCode}
	}
	for i, sec := range secs {
		if sec < LobbyMinTurnDurationSec || sec > LobbyMaxTurnDurationSec || sec%turnDurationStepSec != 0 {
			return TurnDurations{}, CommandError{Code: SettingsBoundsCode}
		}
		out[i] = time.Duration(sec) * time.Second
	}
	return out, nil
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

// ResetForRematch sends a Finished Game back to Configuration for a rematch: the same join code,
// seats, Teams (with every Player's assignment), Host and lobby settings, with the Entries,
// Scores, Play state and fun-stats telemetry cleared so the group writes fresh Entries. The
// pre-Play reaper clock restarts from now, because the rematch is a new Game in all but identity.
// EventSeq and CanvasGen keep counting up so no client can mistake a stale frame for a new one.
// Mirrors rematchState in web/src/local/engine/lifecycle.ts.
//
// It rebuilds the Game from the fields that survive rather than zeroing the rest one by one, so a
// Play field added later is cleared by default instead of leaking into the rematch.
func (g *Game) ResetForRematch(now time.Time) {
	*g = Game{
		ID:                   g.ID,
		JoinCode:             g.JoinCode,
		Stage:                StageConfiguration,
		EventSeq:             g.EventSeq,
		CanvasGen:            g.CanvasGen + 1,
		Players:              g.Players,
		Teams:                g.Teams,
		PlayFormat:           g.PlayFormat,
		Round2Mode:           g.Round2Mode,
		PenaltyMode:          g.PenaltyMode,
		HostID:               g.HostID,
		CreatedAt:            now,
		LastProgressAt:       now,
		TurnDurations:        g.TurnDurations,
		RecapDuration:        g.RecapDuration,
		IntermissionDuration: g.IntermissionDuration,
		EntriesPerPlayer:     g.EntriesPerPlayer,
	}
}
