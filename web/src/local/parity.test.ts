// Cross-engine parity harness — Local (TS) side (issue 86). Replays each golden gameplay script in
// testdata/parity/scripts/ through the Local rule engine and asserts the normalized outcome matches
// testdata/parity/expectations/. The Go suite server/parity_test.go replays the SAME scripts through
// the Online engine and asserts the SAME expectation, so a divergence in either engine fails
// whichever side drifted. Expectations are regenerated from the Go (authority) engine — see
// testdata/parity/README.md.

import { describe, expect, it, vi } from 'vitest'

// Pin the Hat draw order to submission order by making the Hat shuffle identity, mirroring the Go
// harness's identity Registry.shuffle. This is the global Math.random shuffle (engine/util.shuffle);
// the rotation-order shuffle is a separate injected seam passed into dispatch below, so it is
// unaffected. Test-only — the engine is not modified.
vi.mock('./engine/util', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./engine/util')>()
  return { ...actual, shuffle: <T>(items: T[]): T[] => items }
})

import { buildGameStats } from './engine/telemetry'
import type { ShuffleFn } from './engine/util'
import type { TurnDurationsSec } from '../game/protocol'
import {
  advanceIntermissions,
  createLocalGame,
  dispatch,
  expireTurns,
  type LocalEngineState,
} from './localEngine'

// Load every golden script and its expectation as raw JSON via Vite's glob import (the same
// ?raw-fixture convention as protocolContract.test.ts), keyed by basename so the two sides pair up.
const scriptRaw = import.meta.glob('../../../testdata/parity/scripts/*.json', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const expectationRaw = import.meta.glob(
  '../../../testdata/parity/expectations/*.json',
  {
    query: '?raw',
    import: 'default',
    eager: true,
  },
)

function byBasename(mods: Record<string, unknown>): Map<string, string> {
  const out = new Map<string, string>()
  for (const [path, raw] of Object.entries(mods)) {
    out.set(path.slice(path.lastIndexOf('/') + 1), raw as string)
  }
  return out
}

const scripts = byBasename(scriptRaw)
const expectations = byBasename(expectationRaw)

// parityBase mirrors server/parity_test.go's anchor; only the per-command deltas matter.
const PARITY_BASE = 1_700_000_000_000

interface ParityScript {
  playFormat?: 'teams' | 'freeForAll'
  penaltyMode?: 'easy' | 'hard'
  round2Mode?: 'charades' | 'drawing'
  turnDurationsSec?: TurnDurationsSec
  players: string[]
  teams?: Record<string, string[]>
  entries: { by: string; text: string }[]
  rotationPermutation?: string
  commands: ParityCommand[]
}

interface ParityCommand {
  at?: number
  do: string
  guesser?: string
  expectError?: string
  rows?: { entry: string; outcome: string; guesser?: string }[]
}

interface ParityOutcome {
  stage: string
  round: number
  phase: string
  describer: string
  carryRemainingMs: number
  scores: Record<string, number>
  roundScores: Record<string, number>[]
  hat: string[]
  penaltyHold: string[]
  turnLog: { entry: string; outcome: string; guesser?: string }[]
  callouts?: unknown[]
}

function rotationShuffle(name: string): ShuffleFn {
  switch (name) {
    case 'identity':
      return (items) => items
    case 'reverse':
      return (items) => [...items].reverse()
    case 'swapFirstTwo':
      return (items) =>
        items.length > 1 ? [items[1], items[0], ...items.slice(2)] : items
    default:
      throw new Error(`unknown rotationPermutation ${name}`)
  }
}

/** Drive one script and return the logical<->engine id maps alongside the final state. */
class ParityRig {
  state: LocalEngineState
  now = PARITY_BASE
  private readonly script: ParityScript
  private readonly teams: boolean
  private readonly shuffle: ShuffleFn
  private readonly nickToId = new Map<string, string>()

  constructor(script: ParityScript) {
    this.script = script
    this.teams = (script.playFormat ?? 'teams') !== 'freeForAll'
    this.shuffle = rotationShuffle(script.rotationPermutation ?? 'identity')
    this.state = this.setup()
  }

  private apply(
    command: Parameters<typeof dispatch>[1],
    expectError?: string,
  ): void {
    const result = dispatch(this.state, command, this.now, this.shuffle)
    if (expectError) {
      if (result.ok) {
        throw new Error(`${command.type}: want ${expectError}, succeeded`)
      }
      if (result.code !== expectError) {
        throw new Error(`${command.type}: ${result.code}, want ${expectError}`)
      }
      return
    }
    if (!result.ok) {
      throw new Error(`${command.type}: ${result.code}`)
    }
    this.state = result.state
  }

  private setup(): LocalEngineState {
    const [host, ...rest] = this.script.players
    let state = createLocalGame(host)
    this.nickToId.set(host, state.hostId)
    for (const nick of rest) {
      const result = dispatch(state, {
        type: 'addPlayer',
        payload: { nickname: nick },
      })
      if (!result.ok) {
        throw new Error(`addPlayer ${nick}: ${result.code}`)
      }
      state = result.state
      const added = state.players.find((player) => player.nickname === nick)
      if (!added) {
        throw new Error(`addPlayer ${nick}: not found`)
      }
      this.nickToId.set(nick, added.id)
    }

    // Freeze settings pre-lock by setting the fields directly, mirroring the Go harness.
    state = {
      ...state,
      turnDurationsSec: this.script.turnDurationsSec ?? state.turnDurationsSec,
      round2Mode: this.script.round2Mode ?? 'charades',
      penaltyMode: this.script.penaltyMode ?? 'easy',
    }

    if (!this.teams) {
      const result = dispatch(state, {
        type: 'setPlayFormat',
        payload: { playFormat: 'freeForAll' },
      })
      if (!result.ok) {
        throw new Error(`setPlayFormat: ${result.code}`)
      }
      state = result.state
    } else {
      for (const [teamName, members] of Object.entries(
        this.script.teams ?? {},
      )) {
        const team = state.teams.find(
          (candidate) => candidate.name === teamName,
        )
        if (!team) {
          throw new Error(`unknown team ${teamName}`)
        }
        for (const nick of members) {
          const result = dispatch(state, {
            type: 'assignTeam',
            payload: { playerId: this.nickToId.get(nick), teamId: team.id },
          })
          if (!result.ok) {
            throw new Error(`assignTeam ${nick}->${teamName}: ${result.code}`)
          }
          state = result.state
        }
      }
    }

    this.state = state
    this.apply({ type: 'lockRoster' })
    for (const entry of this.script.entries) {
      this.apply({ type: 'submitEntry', payload: { text: entry.text } })
    }
    this.apply({ type: 'startPlay' })
    return this.state
  }

  private activateDescriber(): void {
    // Shared-device handoff: the Describer must hold the device for play commands. Only hand off
    // when someone else is active — activating the already-active seat is rejected as a no-op
    // handoff, and the first Describer is already active after startPlay.
    if (this.state.activePlayerId === this.state.describerId) {
      return
    }
    this.apply({
      type: 'activatePlayer',
      payload: { playerId: this.state.describerId },
    })
  }

  run(): void {
    for (const command of this.script.commands) {
      if (command.at != null) {
        this.now = PARITY_BASE + command.at
      }
      this.runCommand(command)
    }
  }

  private runCommand(command: ParityCommand): void {
    switch (command.do) {
      case 'startTurn':
        this.activateDescriber()
        this.apply({ type: 'startTurn' })
        break
      case 'gotIt': {
        this.activateDescriber()
        const guesserId = this.teams
          ? ''
          : this.nickToId.get(command.guesser ?? '')
        this.apply(
          { type: 'gotIt', payload: { guesserId } },
          command.expectError,
        )
        break
      }
      case 'penalty':
        this.activateDescriber()
        this.apply({ type: 'penalty' }, command.expectError)
        break
      case 'timeout': {
        const result = expireTurns(this.state, this.now)
        this.state = result.state
        break
      }
      case 'revise': {
        this.activateDescriber()
        const revisions = (command.rows ?? []).map((row) => ({
          entryId: this.turnLogEntryId(row.entry),
          outcome: row.outcome as ParityRow['outcome'],
          guesserId: this.nickToId.get(row.guesser ?? ''),
        }))
        this.apply({ type: 'reviseTurnOutcome', payload: { revisions } })
        break
      }
      case 'confirmRecap':
        this.activateDescriber()
        this.apply({ type: 'confirmTurnRecap' })
        break
      case 'advanceIntermission': {
        const result = advanceIntermissions(this.state, this.now)
        this.state = result.state
        break
      }
      case 'startNextRound':
        this.apply({ type: 'startNextRound' })
        break
      default:
        throw new Error(`unknown do ${command.do}`)
    }
  }

  private turnLogEntryId(text: string): string {
    const row = this.state.turnLog.find((entry) => entry.text === text)
    if (!row) {
      throw new Error(`revise: entry ${text} not in turn log`)
    }
    return row.entryId
  }

  normalize(): ParityOutcome {
    const state = this.state
    const idToUnit = new Map<string, string>()
    const idToNick = new Map<string, string>()
    for (const player of state.players) {
      idToNick.set(player.id, player.nickname)
      if (!this.teams) {
        idToUnit.set(player.id, player.nickname)
      }
    }
    if (this.teams) {
      for (const team of state.teams) {
        idToUnit.set(team.id, team.name)
      }
    }

    const unitMap = (
      scores: Record<string, number>,
    ): Record<string, number> => {
      const out: Record<string, number> = {}
      for (const [id, score] of Object.entries(scores)) {
        out[idToUnit.get(id) ?? id] = score
      }
      return out
    }
    const finished = state.stage === 'finished'
    let phase = 'awaitingStart'
    if (state.inRecap) {
      phase = 'recap'
    } else if (state.turnActive) {
      phase = 'inProgress'
    }

    const outcome: ParityOutcome = {
      stage: state.stage,
      round: state.round,
      phase: finished ? '' : phase,
      describer: finished ? '' : (idToNick.get(state.describerId) ?? ''),
      carryRemainingMs: state.carryRemainingMs,
      scores: unitMap(state.scores),
      roundScores: state.roundScores.map(unitMap),
      hat: state.hat.map((entry) => entry.text).sort(),
      penaltyHold: state.penaltyHold.map((entry) => entry.text).sort(),
      turnLog: state.turnLog.map((row) => {
        const out: { entry: string; outcome: string; guesser?: string } = {
          entry: row.text,
          outcome: row.outcome,
        }
        const guesser = row.guesserId ? idToNick.get(row.guesserId) : undefined
        if (guesser) {
          out.guesser = guesser
        }
        return out
      }),
    }
    if (finished) {
      outcome.callouts = normalizeCallouts(state, idToNick)
    }
    return outcome
  }
}

interface ParityRow {
  entryId: string
  outcome: 'got' | 'missed' | 'penalty' | 'neutral'
  guesserId?: string
}

function normalizeCallouts(
  state: LocalEngineState,
  idToNick: Map<string, string>,
): unknown[] {
  const stats = buildGameStats(state)
  if (!stats) {
    return []
  }
  return stats.callouts.map((callout) => {
    const subjects = callout.subjects.map((subject) =>
      subject.kind === 'player'
        ? (idToNick.get(subject.playerId) ?? '')
        : subject.text,
    )
    const out: Record<string, unknown> = { code: callout.code, subjects }
    if (callout.value != null) {
      out.value = callout.value
    }
    if (callout.valueFormat) {
      out.valueFormat = callout.valueFormat
    }
    return out
  })
}

describe('cross-engine parity (local engine)', () => {
  it.each([...scripts.keys()])('%s', (fileName) => {
    const scriptRawJson = scripts.get(fileName)
    const expectationRawJson = expectations.get(fileName)
    if (scriptRawJson == null) {
      throw new Error(`script ${fileName} not found`)
    }
    if (expectationRawJson == null) {
      throw new Error(
        `missing expectation for ${fileName} (regenerate with HAT_PARITY_UPDATE=1)`,
      )
    }
    const script = JSON.parse(scriptRawJson) as ParityScript
    const expected = JSON.parse(expectationRawJson) as ParityOutcome
    const rig = new ParityRig(script)
    rig.run()
    expect(rig.normalize()).toEqual(expected)
  })
})
