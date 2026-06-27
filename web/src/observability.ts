/** Context keys that must never be sent to the server (Entry text, guesses, etc.). */
const BLOCKED_CONTEXT_KEYS = new Set([
  'text',
  'entry',
  'entries',
  'myEntries',
  'guess',
  'word',
  'submission',
])

export type ErrorContext = Record<string, string | number | boolean | undefined>

let errorReportingEnabled = true
let currentGameId: string | null = null

/** Disables server error reporting (e.g. local/offline play per ADR 0006). */
export function setErrorReportingEnabled(enabled: boolean): void {
  errorReportingEnabled = enabled
}

/** Sets the active online Game id for error reports while a WS session is open. */
export function setCurrentGameId(gameId: string | null): void {
  currentGameId = gameId
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message
  }
  if (typeof err === 'string') {
    return err
  }
  return String(err)
}

function errorStack(err: unknown): string | undefined {
  if (err instanceof Error) {
    return err.stack
  }
  return undefined
}

function sanitizeContext(
  context?: ErrorContext,
): Record<string, string | number | boolean> | undefined {
  if (!context) {
    return undefined
  }
  const safe: Record<string, string | number | boolean> = {}
  for (const [key, value] of Object.entries(context)) {
    if (BLOCKED_CONTEXT_KEYS.has(key)) {
      continue
    }
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      safe[key] = value
    }
  }
  return Object.keys(safe).length > 0 ? safe : undefined
}

/**
 * reportError POSTs a client error to the server ingest endpoint. Fire-and-forget; network
 * failures are swallowed. Never includes Entry text or guess content in the payload.
 */
export function reportError(err: unknown, context?: ErrorContext): void {
  if (!errorReportingEnabled) {
    return
  }
  const message = errorMessage(err)
  let stack = errorStack(err)
  const safeContext = sanitizeContext(context)
  if (safeContext) {
    const ctxLine = `context: ${JSON.stringify(safeContext)}`
    stack = stack ? `${stack}\n${ctxLine}` : ctxLine
  }
  const body: {
    message: string
    stack?: string
    url?: string
    gameId?: string
  } = { message }
  if (stack) {
    body.stack = stack
  }
  if (typeof window !== 'undefined') {
    body.url = window.location.href
  }
  if (currentGameId) {
    body.gameId = currentGameId
  }
  void fetch('/api/client-error', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => undefined)
}

/** Structured debug logging for WS lifecycle; suppressed in production builds. */
export function logConnection(
  event: string,
  detail?: Record<string, string | number | boolean>,
): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (detail) {
    console.debug('[hat:connection]', event, detail)
  } else {
    console.debug('[hat:connection]', event)
  }
}

export interface StrokeTrafficLogSnapshot {
  actual: { messages: number; points: number; bytes: number }
  baseline: { messages: number; points: number; bytes: number }
  compressionEnabled: boolean
}

/** Dev-only stroke traffic summary; suppressed in production builds. */
export function logStrokeTraffic(
  direction: 'outbound' | 'inbound',
  snapshot: StrokeTrafficLogSnapshot,
): void {
  if (!import.meta.env.DEV) {
    return
  }
  console.debug('[hat:stroke]', direction, snapshot)
}

/** Registers global error handlers that forward to reportError. */
export function initObservability(): void {
  window.onerror = (message, source, lineno, colno, error) => {
    reportError(error ?? message, { source, lineno, colno })
    return false
  }
  window.addEventListener('unhandledrejection', (event) => {
    reportError(event.reason, { type: 'unhandledrejection' })
  })
}
