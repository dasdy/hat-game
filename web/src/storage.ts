// Local persistence for the player's identity hints. The nickname is remembered so the join
// screen can prefill it; the rejoin token is stored per Game and is honored across a reconnect
// in issue 02 (this slice only issues and stores it).

import { hasLocalStorage } from './safeStorage'

const NICKNAME_KEY = 'hat.nickname'
const REJOIN_PREFIX = 'hat.rejoin.'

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

export function readRejoinToken(gameId: string): string | null {
  if (!hasLocalStorage()) {
    return null
  }
  return localStorage.getItem(REJOIN_PREFIX + gameId)
}

export function writeRejoinToken(gameId: string, token: string): void {
  if (!hasLocalStorage()) {
    return
  }
  localStorage.setItem(REJOIN_PREFIX + gameId, token)
}
