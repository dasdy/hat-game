import { logConnection } from '../observability'
import type { Envelope, ServerEventType } from './protocol'

/** Known server event types — keep in sync with `ServerEventType` in protocol.ts. */
const SERVER_EVENT_TYPES = new Set<ServerEventType>([
  'snapshot',
  'welcome',
  'error',
  'playerJoined',
  'playerRemoved',
  'playerDisconnected',
  'hostChanged',
  'gameEnded',
  'teamAdded',
  'teamRemoved',
  'teamRenamed',
  'playerTeamChanged',
  'playerRenamed',
  'settingsChanged',
  'stageChanged',
  'entrySubmitted',
  'entryEdited',
  'entryRemoved',
  'turnStarted',
  'entryGuessed',
  'entryPenalized',
  'turnEnded',
  'turnRecap',
  'turnRecapRevised',
  'turnRecapConfirmed',
  'roundEnded',
  'roundStarted',
  'seatsReclaimed',
  'strokeStarted',
  'strokePoints',
  'strokeEnded',
  'strokeFilled',
  'strokeUndone',
  'strokeCleared',
])

export function isServerEventType(value: string): value is ServerEventType {
  return SERVER_EVENT_TYPES.has(value as ServerEventType)
}

function isEnvelopeShape(value: unknown): value is Envelope {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.seq === 'number' &&
    typeof candidate.type === 'string' &&
    isServerEventType(candidate.type)
  )
}

/**
 * Parse and validate a raw WebSocket frame at the transport boundary. Malformed envelopes are
 * logged and dropped so they never reach the fold.
 */
export function parseEnvelope(data: string): Envelope | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch {
    logConnection('invalid_envelope', { reason: 'json' })
    return null
  }
  if (!isEnvelopeShape(parsed)) {
    logConnection('invalid_envelope', { reason: 'shape' })
    return null
  }
  return parsed
}
