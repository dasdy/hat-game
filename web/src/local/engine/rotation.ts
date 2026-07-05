// Turn rotation and describer selection (ADR 0006, 0008).
// Owns: the ordered rotation units (Teams vs Free-for-all, ADR 0008), which unit
// is active, which member describes next, and advancing the rotation pointer at
// turn end. Team format cycles members round-robin via teamTurns; FFA treats
// each player as their own unit. zeroScores seeds a per-round score bucket.

import type { LocalEngineState, LocalPlayer } from './types'

export function rotationUnitIDs(state: LocalEngineState): string[] {
  if (state.playFormat === 'freeForAll') {
    return state.players.map((player) => player.id)
  }
  return state.teams.map((team) => team.id)
}

export function activeTeamId(state: LocalEngineState): string {
  return state.teamOrder[state.activeTeamIdx] ?? ''
}

export function teamMembers(
  state: LocalEngineState,
  teamId: string,
): LocalPlayer[] {
  return state.players.filter((player) => player.teamId === teamId)
}

export function zeroScores(state: LocalEngineState): Record<string, number> {
  const out: Record<string, number> = {}
  for (const teamId of state.teamOrder) {
    out[teamId] = 0
  }
  return out
}

/**
 * Resolve the next describer for the currently active unit and reset the
 * in-turn fields. In Teams format the describer round-robins through the Team's
 * frozen memberOrder (shuffled once at startPlay, issue 71) by teamTurns; in FFA
 * the active unit is itself the describer.
 */
export function readyNextDescriber(state: LocalEngineState): LocalEngineState {
  const unitId = activeTeamId(state)
  let describerId = ''
  if (state.playFormat === 'freeForAll') {
    if (state.players.some((player) => player.id === unitId)) {
      describerId = unitId
    }
  } else {
    // Fall back to roster order when memberOrder is absent so Local games persisted mid-Play
    // before the issue-71 shuffle landed still resolve a Describer on the next Turn instead of
    // hanging on a held Turn; fresh games always carry memberOrder from startPlay.
    const order =
      state.memberOrder[unitId] ??
      teamMembers(state, unitId).map((player) => player.id)
    if (order.length > 0) {
      const turns = state.teamTurns[unitId] ?? 0
      describerId = order[turns % order.length] ?? ''
    }
  }
  return {
    ...state,
    turnActive: false,
    currentEntry: null,
    deadline: null,
    describerId,
  }
}

/** Advance the rotation pointer past the active unit and ready its successor. */
export function endTurn(state: LocalEngineState): LocalEngineState {
  const teamId = activeTeamId(state)
  const teamTurns = {
    ...state.teamTurns,
    [teamId]: (state.teamTurns[teamId] ?? 0) + 1,
  }
  const activeTeamIdx =
    state.teamOrder.length > 0
      ? (state.activeTeamIdx + 1) % state.teamOrder.length
      : 0
  return readyNextDescriber({
    ...state,
    teamTurns,
    activeTeamIdx,
  })
}
