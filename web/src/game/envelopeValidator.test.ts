import { describe, expect, it } from 'vitest'
import { isServerEventType, parseEnvelope } from './envelopeValidator'

describe('parseEnvelope', () => {
  it('accepts a minimal valid envelope', () => {
    expect(parseEnvelope(JSON.stringify({ seq: 1, type: 'welcome' }))).toEqual({
      seq: 1,
      type: 'welcome',
    })
  })

  it('returns null for invalid JSON', () => {
    expect(parseEnvelope('not json')).toBeNull()
  })

  it('returns null when seq is missing', () => {
    expect(parseEnvelope(JSON.stringify({ type: 'welcome' }))).toBeNull()
  })

  it('returns null when type is unknown', () => {
    expect(
      parseEnvelope(JSON.stringify({ seq: 0, type: 'notAnEvent' })),
    ).toBeNull()
  })

  it('returns null for non-object payloads', () => {
    expect(parseEnvelope('42')).toBeNull()
    expect(parseEnvelope('null')).toBeNull()
  })
})

describe('isServerEventType', () => {
  it('recognizes known event types', () => {
    expect(isServerEventType('snapshot')).toBe(true)
    expect(isServerEventType('strokeCleared')).toBe(true)
  })

  it('rejects unknown strings', () => {
    expect(isServerEventType('join')).toBe(false)
    expect(isServerEventType('')).toBe(false)
  })
})
