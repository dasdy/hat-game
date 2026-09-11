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
func (r *Registry) PickTeam(gameID, playerID, teamID string) (uint64, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (uint64, error) {
		if game.PlayerByID(playerID) == nil {
			return 0, domain.CommandError{Code: "PLAYER_NOT_FOUND"}
		}
		if err := game.RequireTeam(teamID); err != nil {
			return 0, err
		}
		game.PlayerByID(playerID).TeamID = teamID
		return game.nextEventSeq(), nil
	}, guardConfiguration, guardTeamsFormat)
}

// AssignTeam moves any Player onto a Team during Configuration (Host override).
func (r *Registry) AssignTeam(gameID, playerID, teamID string) (uint64, error) {
	return r.PickTeam(gameID, playerID, teamID)
}

// RenameTeam changes a Team's display name during Configuration.
func (r *Registry) RenameTeam(gameID, hostActorID, teamID, name string) (string, uint64, error) {
	type result struct {
		name string
		seq  uint64
	}
	out, err := mutateLocked(r, gameID, func(game lockedGame) (result, error) {
		team := game.TeamByID(teamID)
		if team == nil {
			return result{}, domain.CommandError{Code: "TEAM_NOT_FOUND"}
		}
		validName, err := domain.ValidateTeamName(name)
		if err != nil {
			return result{}, err
		}
		team.Name = validName
		return result{name: validName, seq: game.nextEventSeq()}, nil
	}, guardHost(hostActorID), guardConfiguration, guardTeamsFormat)
	return out.name, out.seq, err
}

// AddTeam appends an empty Team during Configuration.
func (r *Registry) AddTeam(gameID, hostActorID, name string) (TeamWire, uint64, error) {
	type result struct {
		team TeamWire
		seq  uint64
	}
	out, err := mutateLocked(r, gameID, func(game lockedGame) (result, error) {
		if len(game.Teams) >= domain.MaxTeams {
			return result{}, domain.CommandError{Code: "TEAM_BOUNDS"}
		}
		teamName := strings.TrimSpace(name)
		if teamName == "" {
			teamName = game.NextDefaultTeamName()
		} else {
			validName, err := domain.ValidateTeamName(name)
			if err != nil {
				return result{}, err
			}
			teamName = validName
		}
		team := domain.Team{ID: newTeamID(), Name: teamName}
		game.Teams = append(game.Teams, team)
		return result{team: teamWire(team), seq: game.nextEventSeq()}, nil
	}, guardHost(hostActorID), guardConfiguration, guardTeamsFormat)
	return out.team, out.seq, err
}

// RemoveTeam deletes an empty Team during Configuration.
func (r *Registry) RemoveTeam(gameID, hostActorID, teamID string) (uint64, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (uint64, error) {
		if len(game.Teams) <= domain.MinTeams {
			return 0, domain.CommandError{Code: "TEAM_BOUNDS"}
		}
		if game.TeamByID(teamID) == nil {
			return 0, domain.CommandError{Code: "TEAM_NOT_FOUND"}
		}
		if game.TeamPlayerCount(teamID) > 0 {
			return 0, domain.CommandError{Code: "TEAM_NOT_EMPTY"}
		}
		filtered := game.Teams[:0]
		for _, team := range game.Teams {
			if team.ID != teamID {
				filtered = append(filtered, team)
			}
		}
		game.Teams = filtered
		return game.nextEventSeq(), nil
	}, guardHost(hostActorID), guardConfiguration, guardTeamsFormat)
}

// setPlayFormatResult carries the updated settings and any Players whose Team assignment was
// cleared when switching to Free-for-all (for playerTeamChanged fan-out).
type setPlayFormatResult struct {
	Settings    SettingsWire
	SettingsSeq uint64
	Cleared     []domain.TeamAssignment
	ClearedSeqs []uint64
}

// SetPlayFormat changes the Play format during Configuration (issue 16, ADR 0008).
func (r *Registry) SetPlayFormat(gameID, hostActorID, format string) (setPlayFormatResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (setPlayFormatResult, error) {
		next, err := domain.ParsePlayFormat(format)
		if err != nil {
			return setPlayFormatResult{}, err
		}
		if next == game.PlayFormat {
			return setPlayFormatResult{
				Settings:    settingsWire(game.Game),
				SettingsSeq: game.nextEventSeq(),
			}, nil
		}
		// Switching to Free-for-all clears Team assignments so the flat roster carries no stale Teams;
		// the Teams themselves survive (RemoveTeam keeps the roster at >= MinTeams), so switching back
		// to Teams just needs everyone to pick again — there is nothing to rebuild here.
		var cleared []domain.TeamAssignment
		if next == domain.PlayFormatFreeForAll {
			cleared = game.ClearAssignments()
		}
		game.PlayFormat = next
		settingsSeq := game.nextEventSeq()
		clearedSeqs := make([]uint64, len(cleared))
		for i := range cleared {
			clearedSeqs[i] = game.nextEventSeq()
		}
		return setPlayFormatResult{
			Settings:    settingsWire(game.Game),
			SettingsSeq: settingsSeq,
			Cleared:     cleared,
			ClearedSeqs: clearedSeqs,
		}, nil
	}, guardHost(hostActorID), guardConfiguration)
}

// settingsResult pairs the wire settings with the EventSeq for settingsChanged.
type settingsResult struct {
	Settings SettingsWire
	Seq      uint64
}

// UpdateSettings changes Host-configurable lobby knobs during Configuration (issues 08, 11).
// All fields are validated before any Game field is written, so a mixed valid+invalid batch
// leaves the prior settings untouched.
func (r *Registry) UpdateSettings(
	gameID, hostActorID string,
	entriesPerPlayer *int,
	turnDurationSec *int,
	round2Mode *string,
	penaltyMode *string,
) (settingsResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (settingsResult, error) {
		nextEntries := game.EntriesPerPlayer
		nextTurn := game.TurnDuration
		nextRound2 := game.Round2Mode
		nextPenalty := game.PenaltyMode
		if entriesPerPlayer != nil {
			if err := domain.ValidateEntriesPerPlayer(*entriesPerPlayer); err != nil {
				return settingsResult{}, err
			}
			nextEntries = *entriesPerPlayer
		}
		if turnDurationSec != nil {
			if *turnDurationSec <= 0 {
				return settingsResult{}, domain.CommandError{Code: domain.SettingsBoundsCode}
			}
			d := time.Duration(*turnDurationSec) * time.Second
			if err := domain.ValidateLobbyTurnDuration(d); err != nil {
				return settingsResult{}, err
			}
			nextTurn = d
		}
		if round2Mode != nil {
			mode, err := domain.ParseRound2Mode(*round2Mode)
			if err != nil {
				return settingsResult{}, err
			}
			nextRound2 = mode
		}
		if penaltyMode != nil {
			mode, err := domain.ParsePenaltyMode(*penaltyMode)
			if err != nil {
				return settingsResult{}, err
			}
			nextPenalty = mode
		}
		game.EntriesPerPlayer = nextEntries
		game.TurnDuration = nextTurn
		game.Round2Mode = nextRound2
		game.PenaltyMode = nextPenalty
		return settingsResult{Settings: settingsWire(game.Game), Seq: game.nextEventSeq()}, nil
	}, guardHost(hostActorID), guardConfiguration)
}

// LockRoster advances a Game from Configuration to Submission when every Team is ready. It
// returns the new stage and the per-player Entry quota so the stageChanged broadcast can carry
// the quota immediately, sparing clients a transient "0 entries" view until the next snapshot.
func (r *Registry) LockRoster(gameID, hostActorID string) (string, int, uint64, error) {
	type result struct {
		stage string
		quota int
		seq   uint64
	}
	out, err := mutateLocked(r, gameID, func(game lockedGame) (result, error) {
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
		r.recordProgressLocked(game)
		return result{stage: game.Stage.String(), quota: game.EntriesPerPlayer, seq: game.nextEventSeq()}, nil
	}, guardHost(hostActorID), guardConfiguration)
	return out.stage, out.quota, out.seq, err
}

// assignmentBatch is a set of Team moves with one EventSeq per broadcast row.
type assignmentBatch struct {
	Changed []domain.TeamAssignment
	Seqs    []uint64
}

// ResetAssignments clears every Player's Team during Configuration, returning where each landed
// so the caller can broadcast after releasing the registry lock.
func (r *Registry) ResetAssignments(gameID, hostActorID string) (assignmentBatch, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (assignmentBatch, error) {
		changed := game.ClearAssignments()
		seqs := make([]uint64, len(changed))
		for i := range changed {
			seqs[i] = game.nextEventSeq()
		}
		return assignmentBatch{Changed: changed, Seqs: seqs}, nil
	}, guardHost(hostActorID), guardConfiguration, guardTeamsFormat)
}

// ShuffleAssignments re-rolls all Players onto Teams during Configuration (issue 96), returning
// the Players who moved. It re-rolls everyone, not just the Bench: filling only the gaps cannot
// repair a pre-existing imbalance.
func (r *Registry) ShuffleAssignments(gameID, hostActorID string) (assignmentBatch, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (assignmentBatch, error) {
		changed := game.DealAssignments(r.orderShuffle)
		seqs := make([]uint64, len(changed))
		for i := range changed {
			seqs[i] = game.nextEventSeq()
		}
		return assignmentBatch{Changed: changed, Seqs: seqs}, nil
	}, guardHost(hostActorID), guardConfiguration, guardTeamsFormat)
}
