// Per-Round Turn lengths (issue 85): one full clock per Round, index 0 = Round 1. Shared by the
// lobby UI, the play views, and the Local engine. Mirrors server/domain/lifecycle.go
// TurnDurations.

import {
  MAX_TURN_DURATION_SEC,
  MIN_TURN_DURATION_SEC,
  TURN_DURATION_STEP_SEC,
} from './lobbyBounds'
import type { TurnDurationsSec } from './protocol'

/** The per-Round default: every Round gets today's single 60s clock. */
export const DEFAULT_TURN_DURATION_SEC = 60

export const DEFAULT_TURN_DURATIONS_SEC: TurnDurationsSec = [
  DEFAULT_TURN_DURATION_SEC,
  DEFAULT_TURN_DURATION_SEC,
  DEFAULT_TURN_DURATION_SEC,
]

/**
 * Turn length for a 1-based Round. Out-of-range Rounds clamp to the nearest Round so a view
 * outside Play still gets a usable clock. Mirrors TurnDurations.ForRound.
 */
export function turnDurationSecForRound(
  durations: TurnDurationsSec,
  round: number,
): number {
  const idx = Math.min(Math.max(round, 1), durations.length) - 1
  return durations[idx]
}

/**
 * Narrows an untrusted command payload to a valid lobby set: exactly one value per Round, each
 * inside the lobby bounds and on the step. Mirrors LobbyTurnDurations.
 */
export function isLobbyTurnDurations(
  value: unknown,
): value is TurnDurationsSec {
  return (
    Array.isArray(value) &&
    value.length === DEFAULT_TURN_DURATIONS_SEC.length &&
    value.every(
      (sec) =>
        typeof sec === 'number' &&
        Number.isInteger(sec) &&
        sec >= MIN_TURN_DURATION_SEC &&
        sec <= MAX_TURN_DURATION_SEC &&
        sec % TURN_DURATION_STEP_SEC === 0,
    )
  )
}
