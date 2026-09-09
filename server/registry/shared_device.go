package registry

import (
	"time"
)

// handoffSafe reports whether the Game is at a neutral point where the Active Player may switch
// on a shared device (issue 10). Mid-Turn and other in-flow states reject activatePlayer.
func handoffSafe(game *Game) bool {
	if game == nil {
		return false
	}
	switch game.Stage {
	case StageConfiguration, StageFinished:
		return true
	case StageSubmission:
		return true
	case StagePlay:
		if !game.IntermissionUntil.IsZero() {
			return true
		}
		return game.Phase != PhaseInProgress
	default:
		return false
	}
}

// AddPlayer seats a fresh Player during Configuration. Roster lock rejects new seats.
func (r *Registry) AddPlayer(gameID, nickname string) (JoinResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (JoinResult, error) {
		name, err := validateNickname(nickname)
		if err != nil {
			return JoinResult{}, err
		}
		player := &Player{ID: newPlayerID(), Nickname: name, RejoinToken: newRejoinToken(), Connected: true}
		game.Players = append(game.Players, player)
		return JoinResult{
			Player: game.rosterView(player),
			Token:  player.RejoinToken,
			HostID: game.HostID,
		}, nil
	}, guardConfigurationRoster)
}

// RemovePlayer permanently drops a Player from the roster during Configuration.
func (r *Registry) RemovePlayer(gameID, playerID string) error {
	return r.mutateLockedVoid(gameID, func(game *Game) error {
		if playerID == "" {
			return commandError{Code: "PLAYER_NOT_FOUND"}
		}
		if playerID == game.HostID {
			return commandError{Code: "CANNOT_REMOVE_HOST"}
		}
		if game.PlayerByID(playerID) == nil {
			return commandError{Code: "PLAYER_NOT_FOUND"}
		}
		filtered := game.Players[:0]
		for _, player := range game.Players {
			if player.ID != playerID {
				filtered = append(filtered, player)
			}
		}
		game.Players = filtered
		return nil
	}, guardConfigurationRoster)
}

// RenamePlayer changes a seated Player's display name during Configuration. Authority is
// seat-scoped at the WS layer (self or an own-device seat, ADR 0007), not Host-only.
func (r *Registry) RenamePlayer(gameID, playerID, nickname string) (string, error) {
	return mutateLocked(r, gameID, func(game *Game) (string, error) {
		player := game.PlayerByID(playerID)
		if player == nil {
			return "", commandError{Code: "PLAYER_NOT_FOUND"}
		}
		name, err := validateNickname(nickname)
		if err != nil {
			return "", err
		}
		player.Nickname = name
		return name, nil
	}, guardConfiguration)
}

// ReclaimByToken restores a held seat identified by its rejoin token, in any stage.
func (r *Registry) ReclaimByToken(gameID, rejoinToken string) (JoinResult, error) {
	return mutateLocked(r, gameID, func(game *Game) (JoinResult, error) {
		if rejoinToken == "" {
			return JoinResult{}, commandError{Code: "INVALID_TOKEN"}
		}
		player := game.playerByToken(rejoinToken)
		if player == nil {
			return JoinResult{}, commandError{Code: "INVALID_TOKEN"}
		}
		player.Connected = true
		player.DisconnectedAt = time.Time{}
		return JoinResult{
			Player:      game.rosterView(player),
			Token:       player.RejoinToken,
			HostID:      game.HostID,
			Reconnected: true,
		}, nil
	})
}
