import { describe, expect, it } from 'vitest'
import { foldDelta, foldSnapshot } from './foldGameEvent'
import { emptyGameView } from './gameView'
import type { ClientCommandType, Envelope } from './protocol'
import errorCodesRaw from '../../../testdata/error_codes.json?raw'
import protocolVocabRaw from '../../../testdata/protocol_vocab.json?raw'
import lobbyFixtureRaw from '../../../testdata/protocol_fixtures/lobby.json?raw'
import playTurnFixtureRaw from '../../../testdata/protocol_fixtures/play_turn.json?raw'
import submissionFixtureRaw from '../../../testdata/protocol_fixtures/submission.json?raw'
import intermissionFixtureRaw from '../../../testdata/protocol_fixtures/intermission.json?raw'
import finishedFixtureRaw from '../../../testdata/protocol_fixtures/finished.json?raw'
import protocolSource from './protocol.ts?raw'

interface ProtocolVocab {
  serverEvents: string[]
  clientCommands: string[]
}

interface ErrorCodesManifest {
  serverCodes: string[]
  untranslatedCodes: string[]
  clientOnlyCodes: string[]
}

interface ProtocolFixture {
  description: string
  stage: string
  events: Envelope[]
  commands: { type: ClientCommandType; payload: unknown }[]
}

function unionMembers(source: string, typeName: string): string[] {
  const marker = `export type ${typeName} =`
  const start = source.indexOf(marker)
  if (start < 0) {
    throw new Error(`type ${typeName} not found in protocol.ts`)
  }
  const rest = source.slice(start + marker.length)
  const end = rest.search(/\nexport /)
  const block = end < 0 ? rest : rest.slice(0, end)
  const members: string[] = []
  const inlineFirstRE = /^\s*'([^']+)'/
  const inlineFirst = inlineFirstRE.exec(block)
  if (inlineFirst) {
    members.push(inlineFirst[1])
  }
  for (const match of block.matchAll(/\|\s*'([^']+)'/g)) {
    members.push(match[1])
  }
  return members
}

function sorted(values: readonly string[]): string[] {
  return [...values].sort()
}

function parseFixture(raw: string): ProtocolFixture {
  return JSON.parse(raw) as ProtocolFixture
}

const protocolVocab = JSON.parse(protocolVocabRaw) as ProtocolVocab
const errorCodes = JSON.parse(errorCodesRaw) as ErrorCodesManifest

describe('protocol vocabulary matches Go manifest', () => {
  it('ServerEventType union matches testdata/protocol_vocab.json', () => {
    const fromTs = sorted(unionMembers(protocolSource, 'ServerEventType'))
    expect(fromTs).toEqual(sorted(protocolVocab.serverEvents))
  })

  it('unionMembers includes the first inline union arm', () => {
    const source = "export type Demo = 'alpha' | 'beta'"
    expect(unionMembers(source, 'Demo')).toEqual(['alpha', 'beta'])
  })

  it('ClientCommandType union matches testdata/protocol_vocab.json', () => {
    const fromTs = sorted(unionMembers(protocolSource, 'ClientCommandType'))
    expect(fromTs).toEqual(sorted(protocolVocab.clientCommands))
  })
})

describe('error code manifest', () => {
  it('translateApiError keys cover every server code except the allowlist', async () => {
    const { translateErrorCode } = await import('../i18n/translateApiError')
    const allowlist = new Set(errorCodes.untranslatedCodes)
    const clientOnly = new Set(errorCodes.clientOnlyCodes)
    for (const code of errorCodes.serverCodes) {
      if (allowlist.has(code)) {
        expect(translateErrorCode(code)).toBe('unknown error')
        continue
      }
      expect(translateErrorCode(code)).not.toBe('unknown error')
    }
    for (const code of clientOnly) {
      expect(translateErrorCode(code)).not.toBe('unknown error')
    }
  })
})

describe('protocol fixtures round-trip through the fold', () => {
  const fixtures: [string, string][] = [
    ['lobby', lobbyFixtureRaw],
    ['submission', submissionFixtureRaw],
    ['play_turn', playTurnFixtureRaw],
    ['intermission', intermissionFixtureRaw],
    ['finished', finishedFixtureRaw],
  ]

  it.each(fixtures)(
    '%s fixture events parse and fold without throwing',
    (_name, raw) => {
      const fixture = parseFixture(raw)
      let view = { ...emptyGameView }
      for (const env of fixture.events) {
        expect(protocolVocab.serverEvents).toContain(env.type)
        if (env.type === 'snapshot') {
          view = foldSnapshot(
            view,
            env.payload as Parameters<typeof foldSnapshot>[1],
          )
          continue
        }
        const result = foldDelta(view, env)
        if (result.kind === 'applied') {
          view = result.view
        }
      }
      switch (fixture.stage) {
        case 'lobby':
        case 'submission':
          expect(view.joinCode.length).toBeGreaterThan(0)
          break
        case 'play_turn':
          expect(view.turn?.phase).toBe('inProgress')
          expect(view.hatSize).toBeGreaterThan(0)
          break
        case 'intermission':
          expect(view.stage).toBe('play')
          expect(view.intermissionDeadline).toBeGreaterThan(0)
          expect(view.roundScores.length).toBeGreaterThan(0)
          break
        case 'finished':
          expect(view.stage).toBe('finished')
          expect(view.scoreboard).not.toBeNull()
          break
        default:
          throw new Error(`unknown fixture stage ${fixture.stage}`)
      }
    },
  )

  it.each(fixtures)(
    '%s fixture commands use known ClientCommandType values',
    (_name, raw) => {
      const fixture = parseFixture(raw)
      const commands = unionMembers(protocolSource, 'ClientCommandType')
      for (const command of fixture.commands) {
        expect(commands).toContain(command.type)
        expect(command.payload).toBeTruthy()
      }
    },
  )
})

describe('fold vocabulary guard', () => {
  it('every sequenced ServerEventType is either folded or explicitly out-of-band', async () => {
    const { FOLDED_DELTA_EVENT_TYPES, OUT_OF_BAND_FOLD_EVENTS } =
      await import('./foldGameEvent')
    const allEvents = unionMembers(protocolSource, 'ServerEventType')
    const covered = new Set<string>([
      ...FOLDED_DELTA_EVENT_TYPES,
      ...OUT_OF_BAND_FOLD_EVENTS,
    ])
    for (const eventType of allEvents) {
      expect(covered.has(eventType)).toBe(true)
    }
  })

  it('every ServerEventType is accepted by the envelope validator', async () => {
    const { isServerEventType } = await import('./envelopeValidator')
    for (const eventType of unionMembers(protocolSource, 'ServerEventType')) {
      expect(isServerEventType(eventType)).toBe(true)
    }
  })
})
