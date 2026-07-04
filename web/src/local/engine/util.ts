// Generic engine helpers with no game-rule ownership: id minting, list shuffle,
// and the monotonic event-sequence bump. Kept dependency-free so any module can
// use them without introducing an import cycle.

import type { LocalEngineState } from './types'

export function randomId(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

// ShuffleFn is the injectable rotation-order shuffle seam (issue 71, ADR 0015): a pure
// permutation of a list. Production wires the Math.random shuffle below; tests inject a known
// permutation and the engine core defaults to identity so ordering stays deterministic.
export type ShuffleFn = <T>(items: T[]) => T[]

export function shuffle<T>(items: T[]): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export function bumpSeq(state: LocalEngineState): number {
  return state.seq + 1
}
