import type { LocalEngineState } from './localEngine'

/** Identifies the Entry whose drawing canvas is active; null when no canvas should be shown. */
export function drawingCanvasKey(state: LocalEngineState): string | null {
  if (
    state.stage !== 'play' ||
    state.round !== 2 ||
    state.round2Mode !== 'drawing'
  ) {
    return null
  }
  if (!state.turnActive || !state.currentEntry) {
    return null
  }
  return state.currentEntry.id
}
