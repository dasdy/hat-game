import type { TurnDurationsSec } from './game/protocol'

export type ApiErrorCode =
  | 'HEALTH_CHECK_FAILED'
  | 'GAME_NOT_FOUND'
  | 'CREATE_FAILED'
  | 'RATE_LIMITED'
  | 'REGISTRY_FULL'

export class ApiError extends Error {
  readonly code: ApiErrorCode
  readonly params?: Record<string, string | number>

  constructor(code: ApiErrorCode, params?: Record<string, string | number>) {
    super(code)
    this.name = 'ApiError'
    this.code = code
    this.params = params
  }
}

async function apiErrorFromResponse(
  res: Response,
  fallback: ApiErrorCode,
): Promise<never> {
  let code: ApiErrorCode = fallback
  try {
    const data = (await res.json()) as { code?: string }
    if (
      data.code === 'RATE_LIMITED' ||
      data.code === 'GAME_NOT_FOUND' ||
      data.code === 'CREATE_FAILED' ||
      data.code === 'REGISTRY_FULL'
    ) {
      code = data.code
    }
  } catch {
    // ignore malformed error bodies
  }
  throw new ApiError(code, { status: res.status })
}

export async function fetchHealth(): Promise<string> {
  const res = await fetch('/api/health')
  if (!res.ok) {
    throw new ApiError('HEALTH_CHECK_FAILED', { status: res.status })
  }
  const data = (await res.json()) as { status: string }
  return data.status
}

/** The Game a create call produced: its opaque id, the shareable join code, and a join link. */
export interface CreatedGame {
  id: string
  joinCode: string
  link: string
}

/** Optional timing overrides applied when creating a Game. Omitted fields use server defaults. */
export interface CreateGameOptions {
  turnDurationsSec?: TurnDurationsSec
  intermissionDurationSec?: number
}

/**
 * createGame asks the server to create a new Game and returns its id, join code, and a
 * shareable link embedding the code. The creator becomes the Host when it joins over /ws.
 */
export async function createGame(
  options?: CreateGameOptions,
): Promise<CreatedGame> {
  const res = await fetch('/api/games', {
    method: 'POST',
    headers: options ? { 'Content-Type': 'application/json' } : undefined,
    body: options ? JSON.stringify(options) : undefined,
  })
  if (!res.ok) {
    await apiErrorFromResponse(res, 'CREATE_FAILED')
  }
  return (await res.json()) as CreatedGame
}

/** The Game a resolve call produced: its opaque id and the server-built shareable join link. */
export interface ResolvedGame {
  id: string
  link: string
}

/**
 * resolveCode maps a human-entered join code to its Game id (and the server's canonical share
 * link) so the client can open the WebSocket. An unknown code surfaces as an ApiError carrying
 * the server's stable code.
 */
export async function resolveCode(code: string): Promise<ResolvedGame> {
  const res = await fetch(`/api/games?code=${encodeURIComponent(code)}`)
  if (!res.ok) {
    await apiErrorFromResponse(res, 'GAME_NOT_FOUND')
  }
  return (await res.json()) as ResolvedGame
}
