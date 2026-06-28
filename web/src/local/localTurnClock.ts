// Client-side turn clock for Local games (issue 15, ADR 0006). Mirrors server/turnclock.go.

import {
  advanceIntermissions,
  expireTurns,
  type LocalEngineState,
} from './localEngine'

const TURN_CLOCK_INTERVAL_MS = 1000

export interface PlaySweepResult {
  state: LocalEngineState
  changed: boolean
}

/** Expire lapsed Turns and auto-advance intermissions (injectable now for tests). */
export function sweepPlay(
  state: LocalEngineState,
  now = Date.now(),
): PlaySweepResult {
  let current = state
  let changed = false

  const expired = expireTurns(current, now)
  if (expired.changed) {
    current = expired.state
    changed = true
  }

  const advanced = advanceIntermissions(current, now)
  if (advanced.changed) {
    current = advanced.state
    changed = true
  }

  return { state: current, changed }
}

export type TurnClockStop = () => void

/** Runs sweepPlay on an interval while subscribed; calls onTick when state changes. */
export function startLocalTurnClock(
  getState: () => LocalEngineState,
  onTick: (state: LocalEngineState) => void,
): TurnClockStop {
  const id = window.setInterval(() => {
    const before = getState()
    if (before.stage !== 'play') {
      return
    }
    const { state, changed } = sweepPlay(before)
    if (changed) {
      onTick(state)
    }
  }, TURN_CLOCK_INTERVAL_MS)
  return () => {
    window.clearInterval(id)
  }
}
