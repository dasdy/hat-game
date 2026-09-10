package registry

import (
	"strings"
	"time"

	"github.com/dasdy/hat-game/server/domain"
	"github.com/dasdy/hat-game/server/internal/logging"
)

// defaultTeams seeds a new Game with the two Teams the lobby starts from. It mints IDs, which is
// why it sits with Registry.Create rather than in domain: the model never generates identity.
func defaultTeams() []domain.Team {
	return []domain.Team{
		{ID: newTeamID(), Name: "Team 1"},
		{ID: newTeamID(), Name: "Team 2"},
	}
}

// PickTeam moves a Player onto a Team during Configuration (self-pick).
func (r *Registry) PickTeam(gameID, playerID, teamID string) error {
	return r.mutateLockedVoid(gameID, func(game *domain.Game) error {
		if game.PlayerByID(playerID) == nil {
			return domain.CommandError{Code: "PLAYER_NOT_FOUND"}
		}
		if err := game.RequireTeam(teamID); err != nil {
			return err
		}
		game.PlayerByID(playerID).TeamID = teamID
		return nil
	}, guardConfiguration, guardTeamsFormat)
}

// AssignTeam moves any Player onto a Team during Configuration (Host override).
func (r *Registry) AssignTeam(gameID, playerID, teamID string) error {
	return r.PickTeam(gameID, playerID, teamID)
}

// RenameTeam changes a Team's display name during Configuration.
func (r *Registry) RenameTeam(gameID, teamID, name string) (string, error) {
	return mutateLocked(r, gameID, func(game *domain.Game) (string, error) {
		team := game.TeamByID(teamID)
		if team == nil {
			return "", domain.CommandError{Code: "TEAM_NOT_FOUND"}
		}
		validName, err := domain.ValidateTeamName(name)
		if err != nil {
			return "", err
		}
		team.Name = validName
		return validName, nil
	}, guardConfiguration, guardTeamsFormat)
}

// AddTeam appends an empty Team during Configuration.
func (r *Registry) AddTeam(gameID, name string) (TeamWire, error) {
	return mutateLocked(r, gameID, func(game *domain.Game) (TeamWire, error) {
		if len(game.Teams) >= domain.MaxTeams {
			return TeamWire{}, domain.CommandError{Code: "TEAM_BOUNDS"}
		}
		teamName := strings.TrimSpace(name)
		if teamName == "" {
			teamName = game.NextDefaultTeamName()
		} else {
			validName, err := domain.ValidateTeamName(name)
			if err != nil {
				return TeamWire{}, err
			}
			teamName = validName
		}
		team := domain.Team{ID: newTeamID(), Name: teamName}
		game.Teams = append(game.Teams, team)
		return teamWire(team), nil
	}, guardConfiguration, guardTeamsFormat)
}

// RemoveTeam deletes an empty Team during Configuration.
func (r *Registry) RemoveTeam(gameID, teamID string) error {
	return r.mutateLockedVoid(gameID, func(game *domain.Game) error {
		if len(game.Teams) <= domain.MinTeams {
			return domain.CommandError{Code: "TEAM_BOUNDS"}
		}
		if game.TeamByID(teamID) == nil {
			return domain.CommandError{Code: "TEAM_NOT_FOUND"}
		}
		if game.TeamPlayerCount(teamID) > 0 {
			return domain.CommandError{Code: "TEAM_NOT_EMPTY"}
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

// setPlayFormatResult carries the updated settings and any Players whose Team assignment was
// cleared when switching to Free-for-all (for playerTeamChanged fan-out).
type setPlayFormatResult struct {
	Settings SettingsWire
	Cleared  []domain.TeamAssignment
}

// SetPlayFormat changes the Play format during Configuration (issue 16, ADR 0008).
func (r *Registry) SetPlayFormat(gameID, format string) (setPlayFormatResult, error) {
	return mutateLocked(r, gameID, func(game *domain.Game) (setPlayFormatResult, error) {
		next, err := domain.ParsePlayFormat(format)
		if err != nil {
			return setPlayFormatResult{}, err
		}
		if next == game.PlayFormat {
			return setPlayFormatResult{Settings: settingsWire(game)}, nil
		}
		// Switching to Free-for-all clears Team assignments so the flat roster carries no stale Teams;
		// the Teams themselves survive (RemoveTeam keeps the roster at >= MinTeams), so switching back
		// to Teams just needs everyone to pick again — there is nothing to rebuild here.
		var cleared []domain.TeamAssignment
		if next == domain.PlayFormatFreeForAll {
			cleared = game.ClearAssignments()
		}
		game.PlayFormat = next
		return setPlayFormatResult{
			Settings: settingsWire(game),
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
) (SettingsWire, error) {
	return mutateLocked(r, gameID, func(game *domain.Game) (SettingsWire, error) {
		if entriesPerPlayer != nil {
			if err := domain.ValidateEntriesPerPlayer(*entriesPerPlayer); err != nil {
				return SettingsWire{}, err
			}
			game.EntriesPerPlayer = *entriesPerPlayer
		}
		if turnDurationSec != nil {
			if *turnDurationSec <= 0 {
				return SettingsWire{}, domain.CommandError{Code: domain.SettingsBoundsCode}
			}
			d := time.Duration(*turnDurationSec) * time.Second
			if err := domain.ValidateLobbyTurnDuration(d); err != nil {
				return SettingsWire{}, err
			}
			game.TurnDuration = d
		}
		if round2Mode != nil {
			mode, err := domain.ParseRound2Mode(*round2Mode)
			if err != nil {
				return SettingsWire{}, err
			}
			game.Round2Mode = mode
		}
		if penaltyMode != nil {
			mode, err := domain.ParsePenaltyMode(*penaltyMode)
			if err != nil {
				return SettingsWire{}, err
			}
			game.PenaltyMode = mode
		}
		return settingsWire(game), nil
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
	out, err := mutateLocked(r, gameID, func(game *domain.Game) (result, error) {
		if !game.CanLockRoster() {
			return result{}, domain.CommandError{Code: "ROSTER_NOT_READY"}
		}
		from := game.Stage
		game.Stage = domain.StageSubmission
		logging.StageChange(gameID, from.String(), domain.StageSubmission.String())
		if game.EntriesPerPlayer == 0 {
			game.EntriesPerPlayer = domain.DefaultEntriesPerPlayer
		}
		if game.Submissions == nil {
			game.Submissions = make(map[string][]domain.EntryDraft)
		}
		game.RecordProgress(r.now())
		return result{stage: game.Stage.String(), quota: game.EntriesPerPlayer}, nil
	}, guardConfiguration)
	return out.stage, out.quota, err
}

// ResetAssignments clears every Player's Team during Configuration, returning where each landed
// so the caller can broadcast after releasing the registry lock.
func (r *Registry) ResetAssignments(gameID string) ([]domain.TeamAssignment, error) {
	return mutateLocked(r, gameID, func(game *domain.Game) ([]domain.TeamAssignment, error) {
		return game.ClearAssignments(), nil
	}, guardConfiguration, guardTeamsFormat)
}

// ShuffleAssignments re-rolls all Players onto Teams during Configuration (issue 96), returning
// the Players who moved. It re-rolls everyone, not just the Bench: filling only the gaps cannot
// repair a pre-existing imbalance.
func (r *Registry) ShuffleAssignments(gameID string) ([]domain.TeamAssignment, error) {
	return mutateLocked(r, gameID, func(game *domain.Game) ([]domain.TeamAssignment, error) {
		return game.DealAssignments(r.orderShuffle), nil
	}, guardConfiguration, guardTeamsFormat)
}
