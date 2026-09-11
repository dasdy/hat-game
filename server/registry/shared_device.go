package registry

import (
	"github.com/dasdy/hat-game/server/domain"
)

// AddPlayer seats a fresh Player during Configuration. Roster lock rejects new seats.
func (r *Registry) AddPlayer(gameID, nickname string) (JoinResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (JoinResult, error) {
		name, err := domain.ValidateNickname(nickname)
		if err != nil {
			return JoinResult{}, err
		}
		player := &domain.Player{ID: newPlayerID(), Nickname: name, RejoinToken: newRejoinToken(), Connected: true}
		game.Players = append(game.Players, player)
		return JoinResult{
			Player: rosterView(game.Game, player),
			Token:  player.RejoinToken,
			HostID: game.HostID,
		}, nil
	}, guardConfigurationRoster)
}

// RemovePlayer permanently drops a Player from the roster during Configuration.
func (r *Registry) RemovePlayer(gameID, playerID string) error {
	return r.mutateLockedVoid(gameID, func(game lockedGame) error {
		if playerID == "" {
			return domain.CommandError{Code: "PLAYER_NOT_FOUND"}
		}
		if playerID == game.HostID {
			return domain.CommandError{Code: "CANNOT_REMOVE_HOST"}
		}
		if game.PlayerByID(playerID) == nil {
			return domain.CommandError{Code: "PLAYER_NOT_FOUND"}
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
	return mutateLocked(r, gameID, func(game lockedGame) (string, error) {
		player := game.PlayerByID(playerID)
		if player == nil {
			return "", domain.CommandError{Code: "PLAYER_NOT_FOUND"}
		}
		name, err := domain.ValidateNickname(nickname)
		if err != nil {
			return "", err
		}
		player.Nickname = name
		return name, nil
	}, guardConfiguration)
}

// ReclaimByToken restores a held seat identified by its rejoin token, in any stage.
func (r *Registry) ReclaimByToken(gameID, rejoinToken string) (JoinResult, error) {
	return mutateLocked(r, gameID, func(game lockedGame) (JoinResult, error) {
		if rejoinToken == "" {
			return JoinResult{}, domain.CommandError{Code: "INVALID_TOKEN"}
		}
		player := game.PlayerByToken(rejoinToken)
		if player == nil {
			return JoinResult{}, domain.CommandError{Code: "INVALID_TOKEN"}
		}
		player.Reconnect()
		return JoinResult{
			Player:      rosterView(game.Game, player),
			Token:       player.RejoinToken,
			HostID:      game.HostID,
			Reconnected: true,
		}, nil
	})
}
