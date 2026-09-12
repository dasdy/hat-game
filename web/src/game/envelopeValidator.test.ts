import { describe, expect, it } from 'vitest'
import { isServerEventType, parseEnvelope } from './envelopeValidator'

describe('parseEnvelope', () => {
  it('accepts a minimal valid envelope', () => {
    expect(parseEnvelope(JSON.stringify({ seq: 1, type: 'welcome' }))).toEqual({
      seq: 1,
      type: 'welcome',
    })
  })

  it.each([
    ['invalid JSON', 'not json'],
    ['missing seq', JSON.stringify({ type: 'welcome' })],
    ['unknown type', JSON.stringify({ seq: 0, type: 'notAnEvent' })],
    ['number payload', '42'],
    ['null payload', 'null'],
  ])('returns null for %s', (_name, raw) => {
    expect(parseEnvelope(raw)).toBeNull()
  })
})

describe('isServerEventType', () => {
  it('recognizes known event types', () => {
    expect(isServerEventType('snapshot')).toBe(true)
    expect(isServerEventType('strokeCleared')).toBe(true)
    expect(isServerEventType('entryEdited')).toBe(true)
    expect(isServerEventType('entryRemoved')).toBe(true)
  })

  it('rejects unknown strings', () => {
    expect(isServerEventType('join')).toBe(false)
    expect(isServerEventType('')).toBe(false)
  })
})

describe('parseEnvelope entry mutations', () => {
  it('accepts entryEdited and entryRemoved envelopes', () => {
    expect(
      parseEnvelope(
        JSON.stringify({
          seq: 1,
          type: 'entryEdited',
          payload: { playerId: 'p1', count: 1, done: false },
        }),
      ),
    ).toMatchObject({ seq: 1, type: 'entryEdited' })
    expect(
      parseEnvelope(
        JSON.stringify({
          seq: 2,
          type: 'entryRemoved',
          payload: { playerId: 'p1', id: 'e1', count: 0, done: false },
        }),
      ),
    ).toMatchObject({ seq: 2, type: 'entryRemoved' })
  })
})
