// Command preconditions and EngineResult constructors.
// Owns: the stage guards (configuration/submission/play), the describer guard
// (ADR 0007 — non-host play commands require the Active Player to be the
// Describer), and the ok/err helpers. Guards return an error code string or
// null; ok stamps lastProgressAt so the no-progress reaper stays accurate.

import type { EngineResult, LocalEngineState } from './types'
import type { Envelope } from '../../game/protocol'

export function guardConfiguration(state: LocalEngineState): string | null {
  return state.stage === 'configuration' ? null : 'WRONG_STAGE'
}

export function guardSubmission(state: LocalEngineState): string | null {
  return state.stage === 'submission' ? null : 'WRONG_STAGE'
}

export function guardPlay(state: LocalEngineState): string | null {
  return state.stage === 'play' ? null : 'WRONG_STAGE'
}

export function guardFinished(state: LocalEngineState): string | null {
  return state.stage === 'finished' ? null : 'WRONG_STAGE'
}

export function guardDescriber(state: LocalEngineState): string | null {
  if (state.activePlayerId !== state.describerId) {
    return 'NOT_DESCRIBER'
  }
  return null
}

export function err(code: string): EngineResult {
  return { ok: false, code }
}

export function ok(
  state: LocalEngineState,
  events: Envelope[],
  now = Date.now(),
): EngineResult {
  const next = { ...state, lastProgressAt: now }
  return { ok: true, state: next, events }
}
