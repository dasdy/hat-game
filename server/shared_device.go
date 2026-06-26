package main

import (
	"strings"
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
		return !game.TurnActive
	default:
		return false
	}
}

// AddPlayer seats a fresh Player during Configuration. Roster lock rejects new seats.
func (r *Registry) AddPlayer(gameID, nickname string) (joinResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return joinResult{}, commandError{Code: "GAME_NOT_FOUND"}
	}
	if game.Stage != StageConfiguration {
		return joinResult{}, commandError{Code: "ROSTER_LOCKED"}
	}
	name := strings.TrimSpace(nickname)
	if name == "" || len([]rune(name)) > maxNicknameLen {
		return joinResult{}, commandError{Code: "NICKNAME_INVALID"}
	}
	player := &Player{ID: newPlayerID(), Nickname: name, RejoinToken: newRejoinToken(), Connected: true}
	game.Players = append(game.Players, player)
	return joinResult{
		Player: game.rosterView(player),
		Token:  player.RejoinToken,
		HostID: game.HostID,
	}, nil
}

// RemovePlayer permanently drops a Player from the roster during Configuration.
func (r *Registry) RemovePlayer(gameID, playerID string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return commandError{Code: "GAME_NOT_FOUND"}
	}
	if game.Stage != StageConfiguration {
		return commandError{Code: "ROSTER_LOCKED"}
	}
	if playerID == "" {
		return commandError{Code: "PLAYER_NOT_FOUND"}
	}
	if playerID == game.HostID {
		return commandError{Code: "CANNOT_REMOVE_HOST"}
	}
	if game.playerByID(playerID) == nil {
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
}

// ReclaimByToken restores a held seat identified by its rejoin token, in any stage.
func (r *Registry) ReclaimByToken(gameID, rejoinToken string) (joinResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	game, exists := r.games[gameID]
	if !exists {
		return joinResult{}, commandError{Code: "GAME_NOT_FOUND"}
	}
	if rejoinToken == "" {
		return joinResult{}, commandError{Code: "INVALID_TOKEN"}
	}
	player := game.playerByToken(rejoinToken)
	if player == nil {
		return joinResult{}, commandError{Code: "INVALID_TOKEN"}
	}
	player.Connected = true
	player.DisconnectedAt = time.Time{}
	return joinResult{
		Player:      game.rosterView(player),
		Token:       player.RejoinToken,
		HostID:      game.HostID,
		Reconnected: true,
	}, nil
}
