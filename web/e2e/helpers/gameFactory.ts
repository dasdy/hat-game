import type { APIRequestContext } from '@playwright/test'

/** Create-game timing overrides; `turnDurationsSec` carries one Turn length per Round. */
export interface TestTimers {
  turnDurationsSec?: readonly [number, number, number]
  intermissionDurationSec?: number
}

export const SHORT_TIMERS: TestTimers = {
  turnDurationsSec: [5, 5, 5],
  intermissionDurationSec: 2,
}

export interface CreatedGame {
  id: string
  joinCode: string
  link: string
}

export async function createTestGame(
  request: APIRequestContext,
  timers: TestTimers = SHORT_TIMERS,
): Promise<CreatedGame> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const response = await request.post('/api/games', { data: timers })
    if (response.status() === 429) {
      await new Promise((resolve) => {
        setTimeout(resolve, 2_000)
      })
      continue
    }
    if (!response.ok()) {
      throw new Error(`createTestGame failed: ${String(response.status())}`)
    }
    return (await response.json()) as CreatedGame
  }
  throw new Error('createTestGame failed: rate limited after retries')
}
