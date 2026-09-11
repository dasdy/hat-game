package registry

// ScopedSnapshot builds the per-recipient connect/resnapshot view under the registry lock, so the
// live Game (Stage, Submissions) is never read while another command mutates it. Building the base
// roster (buildSnapshot) and applying the per-recipient overlay (ScopeSnapshot) must share one
// lock hold; doing them separately reintroduces the race a hub-side ScopeSnapshot would create.
func (r *Registry) ScopedSnapshot(gameID, recipientPlayerID string) (SnapshotPayload, uint64, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	game, exists := r.games[gameID]
	if !exists {
		return SnapshotPayload{}, 0, false
	}
	return scopeSnapshot(buildSnapshot(game), game, recipientPlayerID), game.EventSeq, true
}

// ScopeOf captures the immutable scoping state an event fan-out needs, under the registry lock,
// so the hub never reads the live Game during a broadcast (ADR 0002). It returns false for an
// unknown Game.
func (r *Registry) ScopeOf(gameID string) (GameScope, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	game, exists := r.games[gameID]
	if !exists {
		return GameScope{}, false
	}
	return scopeFromGame(game), true
}
