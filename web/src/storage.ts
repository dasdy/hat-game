// Local persistence for the player's identity hints. The nickname is remembered so the join
// screen can prefill it; rejoin tokens are stored per Game and honored across reconnect (issue 02,
// issue 10 multi-seat).

import { hasLocalStorage } from './safeStorage'

const NICKNAME_KEY = 'hat.nickname'
const REJOIN_PREFIX = 'hat.rejoin.'
// Placeholder key for a migrated legacy single-token string, before the Player id is known. It is
// dropped as soon as a real seat is written so it cannot masquerade as a second seat (issue 10).
const LEGACY_SEAT_KEY = '_'

export interface SeatTokens {
  tokens: Record<string, string>
  activePlayerId?: string
}

function rejoinKey(gameId: string): string {
  return REJOIN_PREFIX + gameId
}

function parseSeatTokens(raw: string | null): SeatTokens | null {
  if (!raw) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'tokens' in parsed &&
      typeof (parsed as SeatTokens).tokens === 'object'
    ) {
      return parsed as SeatTokens
    }
  } catch {
    // Legacy single-token string — migrated on read.
  }
  return { tokens: { [LEGACY_SEAT_KEY]: raw } }
}

export function readNickname(): string {
  if (!hasLocalStorage()) {
    return ''
  }
  return localStorage.getItem(NICKNAME_KEY) ?? ''
}

export function writeNickname(nickname: string): void {
  if (!hasLocalStorage()) {
    return
  }
  localStorage.setItem(NICKNAME_KEY, nickname)
}

/** Returns every stored rejoin token for a Game (issue 10 multi-seat). */
export function readSeatTokens(gameId: string): SeatTokens | null {
  if (!hasLocalStorage()) {
    return null
  }
  return parseSeatTokens(localStorage.getItem(rejoinKey(gameId)))
}

export function writeSeatToken(
  gameId: string,
  playerId: string,
  token: string,
): void {
  if (!hasLocalStorage()) {
    return
  }
  const existing = readSeatTokens(gameId) ?? { tokens: {} }
  // Once the server hands us a real Player id, retire the legacy placeholder so a single-seat
  // device is never miscounted as multi-seat on the next reconnect.
  existing.tokens = Object.fromEntries(
    Object.entries(existing.tokens).filter(([id]) => id !== LEGACY_SEAT_KEY),
  )
  existing.tokens[playerId] = token
  localStorage.setItem(rejoinKey(gameId), JSON.stringify(existing))
}

export function writeActivePlayerId(gameId: string, playerId: string): void {
  if (!hasLocalStorage()) {
    return
  }
  const existing = readSeatTokens(gameId) ?? { tokens: {} }
  existing.activePlayerId = playerId
  localStorage.setItem(rejoinKey(gameId), JSON.stringify(existing))
}

/** Drops a stored rejoin token when a device-local seat is removed (issue 20). */
export function removeSeatToken(gameId: string, playerId: string): void {
  if (!hasLocalStorage()) {
    return
  }
  const existing = readSeatTokens(gameId)
  if (!existing) {
    return
  }
  const rest = Object.fromEntries(
    Object.entries(existing.tokens).filter(([id]) => id !== playerId),
  )
  const next: SeatTokens = { tokens: rest }
  if (existing.activePlayerId && existing.activePlayerId !== playerId) {
    next.activePlayerId = existing.activePlayerId
  }
  if (Object.keys(rest).length === 0) {
    localStorage.removeItem(rejoinKey(gameId))
    return
  }
  localStorage.setItem(rejoinKey(gameId), JSON.stringify(next))
}
