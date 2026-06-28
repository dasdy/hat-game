// Minimal Local game engine for issue 13 — proves persist / resume / reaper wiring.
// Replaced by the real local engine in issue 14.

import {
  type LocalPlayer,
  type LocalStage,
  type PersistedLocalGame,
  readLocalGame,
  writeLocalGame,
} from './localGameStorage'

export interface StubEngineState {
  id: string
  stage: LocalStage
  createdAt: number
  lastProgressAt: number
  players: LocalPlayer[]
  rosterLocked: boolean
}

function randomId(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function createLocalGame(
  hostNickname: string,
  now = Date.now(),
): StubEngineState {
  const hostId = randomId()
  return {
    id: randomId(),
    stage: 'configuration',
    createdAt: now,
    lastProgressAt: now,
    rosterLocked: false,
    players: [{ id: hostId, nickname: hostNickname, isHost: true }],
  }
}

export function toPersisted(state: StubEngineState): PersistedLocalGame {
  return {
    version: 1,
    id: state.id,
    stage: state.stage,
    createdAt: state.createdAt,
    lastProgressAt: state.lastProgressAt,
    players: state.players,
  }
}

export function fromPersisted(raw: PersistedLocalGame): StubEngineState {
  return {
    id: raw.id,
    stage: raw.stage,
    createdAt: raw.createdAt,
    lastProgressAt: raw.lastProgressAt,
    players: raw.players,
    rosterLocked: raw.stage !== 'configuration',
  }
}

export function persistState(state: StubEngineState): void {
  writeLocalGame(toPersisted(state))
}

export function restoreState(): StubEngineState | null {
  const raw = readLocalGame()
  if (!raw) {
    return null
  }
  return fromPersisted(raw)
}

export function bumpProgress(
  state: StubEngineState,
  now = Date.now(),
): StubEngineState {
  return { ...state, lastProgressAt: now }
}

export function addPlayer(
  state: StubEngineState,
  nickname: string,
): StubEngineState {
  if (state.rosterLocked || state.stage !== 'configuration') {
    return state
  }
  const trimmed = nickname.trim()
  if (!trimmed) {
    return state
  }
  return {
    ...state,
    players: [
      ...state.players,
      { id: randomId(), nickname: trimmed, isHost: false },
    ],
  }
}

export function lockRoster(
  state: StubEngineState,
  now = Date.now(),
): StubEngineState {
  if (state.rosterLocked || state.stage !== 'configuration') {
    return state
  }
  return {
    ...state,
    stage: 'submission',
    rosterLocked: true,
    lastProgressAt: now,
  }
}

export function startPlay(
  state: StubEngineState,
  now = Date.now(),
): StubEngineState {
  if (state.stage !== 'submission') {
    return state
  }
  return {
    ...state,
    stage: 'play',
    lastProgressAt: now,
  }
}
