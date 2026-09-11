// Code generated from server/registry/config.go lobby bounds; DO NOT EDIT.
// Regenerate after changing a bound with:
//   go test ./server/registry -run TestLobbyBoundsTSInSync -update
// The same test fails if this file drifts from the Go source of truth.

export const MIN_ENTRIES_PER_PLAYER = 3
export const MAX_ENTRIES_PER_PLAYER = 10
export const MIN_TURN_DURATION_SEC = 30
export const MAX_TURN_DURATION_SEC = 120
export const TURN_DURATION_STEP_SEC = 15
export const MIN_TEAMS = 2
export const MAX_TEAMS = 6
export const MIN_PLAYERS_PER_TEAM = 2
export const MAX_ENTRY_LEN = 100
