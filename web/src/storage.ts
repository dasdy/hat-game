// Local persistence for the player's identity hints. The nickname is remembered so the join
// screen can prefill it; rejoin tokens are stored per Game and honored across reconnect (issue 02,
// issue 10 multi-seat).

import { hasLocalStorage } from './safeStorage'

const NICKNAME_KEY = 'hat.nickname'
const REJOIN_PREFIX = 'hat.rejoin.'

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
  return { tokens: { _: raw } }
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

/** Primary rejoin token for single-seat reconnect (first seated Player). */
export function readRejoinToken(gameId: string): string | null {
  const seats = readSeatTokens(gameId)
  if (!seats) {
    return null
  }
  const tokens = Object.values(seats.tokens)
  return tokens[0] ?? null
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

export function allRejoinTokens(gameId: string): string[] {
  const seats = readSeatTokens(gameId)
  if (!seats) {
    return []
  }
  return Object.values(seats.tokens)
}

export function readStoredActivePlayerId(gameId: string): string | undefined {
  return readSeatTokens(gameId)?.activePlayerId
}

/** @deprecated Use writeSeatToken — kept for callers that only know one seat. */
export function writeRejoinToken(gameId: string, token: string): void {
  writeSeatToken(gameId, '_legacy', token)
}
