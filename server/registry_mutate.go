package main

// gameGuard is a stage/format check run after lock and lookup, before mutation.
type gameGuard func(*Game) error

func guardConfiguration(g *Game) error {
	if g.Stage != StageConfiguration {
		return commandError{Code: "WRONG_STAGE"}
	}
	return nil
}

func guardSubmission(g *Game) error {
	if g.Stage != StageSubmission {
		return commandError{Code: "WRONG_STAGE"}
	}
	return nil
}

// guardConfigurationRoster rejects roster edits after Configuration (shared-device path).
func guardConfigurationRoster(g *Game) error {
	if g.Stage != StageConfiguration {
		return commandError{Code: "ROSTER_LOCKED"}
	}
	return nil
}

func guardTeamsFormat(g *Game) error {
	return g.requireTeamsFormat()
}

func guardDescriberTurn(playerID string) gameGuard {
	return func(g *Game) error {
		if g.Stage != StagePlay {
			return commandError{Code: "WRONG_STAGE"}
		}
		if playerID == "" || playerID != g.DescriberID {
			return commandError{Code: "NOT_DESCRIBER"}
		}
		return nil
	}
}

// mutateLocked acquires the registry write lock, looks up the Game, runs guards, then mutate.
//
//nolint:ireturn // generic helper forwards the mutation closure's result type.
func mutateLocked[T any](
	registry *Registry,
	gameID string,
	mutate func(*Game) (T, error),
	guards ...gameGuard,
) (T, error) {
	registry.mu.Lock()
	defer registry.mu.Unlock()
	game, ok := registry.games[gameID]
	if !ok {
		var zero T
		return zero, commandError{Code: "GAME_NOT_FOUND"}
	}
	for _, guard := range guards {
		if err := guard(game); err != nil {
			var zero T
			return zero, err
		}
	}
	return mutate(game)
}

func (r *Registry) mutateLockedVoid(
	gameID string,
	mutate func(*Game) error,
	guards ...gameGuard,
) error {
	_, err := mutateLocked(r, gameID, func(g *Game) (struct{}, error) {
		return struct{}{}, mutate(g)
	}, guards...)
	return err
}

// drawingMutate runs a Drawing Describer-only mutation under the registry write lock. It returns
// false when the Game is missing or the sender is not the active Drawing Describer.
//
//nolint:ireturn // generic helper forwards the mutation closure's result type.
func drawingMutate[T any](
	registry *Registry,
	gameID, playerID string,
	mutate func(*Game) (T, bool),
) (T, bool) {
	registry.mu.Lock()
	defer registry.mu.Unlock()
	game, ok := registry.games[gameID]
	if !ok || !game.requireDrawingDescriber(playerID) {
		var zero T
		return zero, false
	}
	return mutate(game)
}
