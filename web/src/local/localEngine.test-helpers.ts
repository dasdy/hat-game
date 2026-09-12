import { expect } from 'vitest'
import {
  createLocalGame,
  dispatch,
  expireTurns,
  type LocalEngineState,
} from './localEngine'
import type { PenaltyMode } from '../game/protocol'

export function fakeLocalStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear: () => {
      store.clear()
    },
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    removeItem: (key) => {
      store.delete(key)
    },
    setItem: (key, value) => {
      store.set(key, value)
    },
  }
}

export function apply(
  state: LocalEngineState,
  command: Parameters<typeof dispatch>[1],
  now?: number,
): LocalEngineState {
  const result = dispatch(state, command, now)
  if (!result.ok) {
    throw new Error(result.code)
  }
  return result.state
}

export function expectReject(
  state: LocalEngineState,
  command: Parameters<typeof dispatch>[1],
  code: string,
  now?: number,
): void {
  const result = dispatch(state, command, now)
  expect(result.ok).toBe(false)
  if (!result.ok) {
    expect(result.code).toBe(code)
  }
}

/**
 * Confirm the Turn recap the Describer is currently in (ADR 0010). A closed Turn
 * now pauses in recap before rotation advances; the Describer holds the device,
 * so activate their seat and confirm.
 */
export function confirmRecap(
  state: LocalEngineState,
  now?: number,
): LocalEngineState {
  expect(state.inRecap).toBe(true)
  const activated = apply(
    state,
    { type: 'activatePlayer', payload: { playerId: state.describerId } },
    now,
  )
  return apply(activated, { type: 'confirmTurnRecap' }, now)
}

export function setupFourPlayers(): LocalEngineState {
  let state = createLocalGame('Host')
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'B' },
  })
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'C' },
  })
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'D' },
  })
  const [host, b, c, d] = state.players
  state = apply(state, {
    type: 'assignTeam',
    payload: { playerId: host.id, teamId: state.teams[0].id },
  })
  state = apply(state, {
    type: 'assignTeam',
    payload: { playerId: b.id, teamId: state.teams[0].id },
  })
  state = apply(state, {
    type: 'assignTeam',
    payload: { playerId: c.id, teamId: state.teams[1].id },
  })
  state = apply(state, {
    type: 'assignTeam',
    payload: { playerId: d.id, teamId: state.teams[1].id },
  })
  return state
}

export function reachPlay(
  entries: string[] = ['Marie Curie', 'Rubber duck'],
  penaltyMode: PenaltyMode = 'easy',
): LocalEngineState {
  let state = setupFourPlayers()
  state = apply(state, { type: 'lockRoster' })
  for (const text of entries) {
    state = apply(state, { type: 'submitEntry', payload: { text } })
  }
  return { ...apply(state, { type: 'startPlay' }), penaltyMode }
}

export function setupFFAPlayers(): LocalEngineState {
  let state = createLocalGame('Host')
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'Guest' },
  })
  state = apply(state, {
    type: 'setPlayFormat',
    payload: { playFormat: 'freeForAll' },
  })
  return state
}

export function setupThreeFFAPlayers(): LocalEngineState {
  let state = createLocalGame('Host')
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'Theo' },
  })
  state = apply(state, {
    type: 'addPlayer',
    payload: { nickname: 'Iris' },
  })
  state = apply(state, {
    type: 'setPlayFormat',
    payload: { playFormat: 'freeForAll' },
  })
  return state
}

export function reachThreePlayerFFAPlay(
  entries: string[] = ['Marie Curie', 'Rubber duck'],
  penaltyMode: PenaltyMode = 'easy',
): LocalEngineState {
  let state = setupThreeFFAPlayers()
  state = apply(state, { type: 'lockRoster' })
  for (const text of entries) {
    state = apply(state, { type: 'submitEntry', payload: { text } })
  }
  return { ...apply(state, { type: 'startPlay' }), penaltyMode }
}

export function reachFFAPlay(
  entries: string[] = ['Marie Curie', 'Rubber duck'],
  penaltyMode: PenaltyMode = 'easy',
): LocalEngineState {
  let state = setupFFAPlayers()
  state = apply(state, { type: 'lockRoster' })
  for (const text of entries) {
    state = apply(state, { type: 'submitEntry', payload: { text } })
  }
  return { ...apply(state, { type: 'startPlay' }), penaltyMode }
}

export const BASE_NOW = Date.parse('2026-06-24T12:00:00Z')

/**
 * Drive the active unit's Turn to a scoreboard intermission via the timeout path. Since issue 75
 * (ADR 0016) a Round ends into an intermission — next unit, full clock — only when the clock runs
 * out with no leftover time; a mid-Turn Hat exhaustion carries the leftover time over to the same
 * unit instead. Got-its every Entry but the last, times the Turn out with the final Entry in hand,
 * credits it in recap, and confirms — so the Hat empties under the timeout reason. `guesserId` is
 * the credited Guesser in Free-for-all (empty in Teams).
 */
export function reachRoundIntermission(
  state: LocalEngineState,
  guesserId = '',
  now = BASE_NOW,
): LocalEngineState {
  const gotItCmd: Parameters<typeof dispatch>[1] = guesserId
    ? { type: 'gotIt', payload: { guesserId } }
    : { type: 'gotIt' }
  let s = apply(
    state,
    { type: 'activatePlayer', payload: { playerId: state.describerId } },
    now,
  )
  s = apply(s, { type: 'startTurn' }, now)
  while (s.hat.length > 0) {
    s = apply(s, gotItCmd, now)
  }
  const inHand = s.currentEntry
  if (!inHand) {
    throw new Error('reachRoundIntermission: no in-hand Entry to time out')
  }
  const timeout = (s.deadline ?? now) + 1000
  s = expireTurns(s, timeout).state
  s = apply(
    s,
    {
      type: 'reviseTurnOutcome',
      payload: {
        revisions: [
          {
            entryId: inHand.id,
            outcome: 'got',
            ...(guesserId ? { guesserId } : {}),
          },
        ],
      },
    },
    timeout,
  )
  return apply(s, { type: 'confirmTurnRecap' }, timeout)
}
