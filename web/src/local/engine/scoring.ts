// Scoring rules for a guessed or penalized entry (ADR 0008, 0009).
// Owns: the point values and how a correct guess credits the scoreboard, both
// cumulative and per-round. Teams format credits the active Team +1; Free-for-all
// credits the Describer +2 and the Guesser +1 (ADR 0008).
//
// Single source of truth for the point values, mirrored by the Go online engine
// in server/domain/scoring.ts's Go twin, server/domain/scoring.go — keep the two in sync (see
// issue 65). The
// penalty value is applied by the penalty command handler, not creditEntry.

import type { LocalEngineState } from './types'
import { activeTeamId } from './rotation'

/** Point values shared across the local engine (mirror of server/domain/scoring.go). */
export const SCORING = {
  /** Teams: correct guess credits the active Team. */
  teamGotIt: 1,
  /** FFA: correct guess credits the Describer. */
  ffaDescriber: 2,
  /** FFA: correct guess credits the Guesser. */
  ffaGuesser: 1,
  /** Any format: a rule-break penalty debits the offending unit. */
  penalty: -1,
} as const

export function playerById(state: LocalEngineState, playerId: string) {
  return state.players.find((player) => player.id === playerId)
}

/**
 * Compute the scoreboard deltas for a correct guess. Returns the updated
 * cumulative and per-round scores plus the amount to add to the live turn score,
 * or an error code when an FFA guesser credit is invalid.
 */
export function creditEntry(
  state: LocalEngineState,
  describerId: string,
  guesserId: string,
):
  | {
      scores: Record<string, number>
      roundScores: LocalEngineState['roundScores']
      turnScoreDelta: number
    }
  | { error: string } {
  const roundIdx = state.round - 1
  if (state.playFormat !== 'freeForAll') {
    const teamId = activeTeamId(state)
    return {
      scores: {
        ...state.scores,
        [teamId]: (state.scores[teamId] ?? 0) + SCORING.teamGotIt,
      },
      roundScores: state.roundScores.map((round, index) =>
        index === roundIdx
          ? { ...round, [teamId]: (round[teamId] ?? 0) + SCORING.teamGotIt }
          : { ...round },
      ),
      turnScoreDelta: SCORING.teamGotIt,
    }
  }
  if (
    guesserId === '' ||
    guesserId === describerId ||
    playerById(state, guesserId) == null
  ) {
    return { error: 'INVALID_CREDIT' }
  }
  return {
    scores: {
      ...state.scores,
      [describerId]: (state.scores[describerId] ?? 0) + SCORING.ffaDescriber,
      [guesserId]: (state.scores[guesserId] ?? 0) + SCORING.ffaGuesser,
    },
    roundScores: state.roundScores.map((round, index) =>
      index === roundIdx
        ? {
            ...round,
            [describerId]: (round[describerId] ?? 0) + SCORING.ffaDescriber,
            [guesserId]: (round[guesserId] ?? 0) + SCORING.ffaGuesser,
          }
        : { ...round },
    ),
    turnScoreDelta: SCORING.ffaDescriber + SCORING.ffaGuesser,
  }
}
