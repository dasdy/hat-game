// Hat pool management and draw restrictions (ADR 0009).
// Owns: which entry the active unit may draw next (penalty draw restrictions),
// removing the drawn entry into the describer's hand, merging the penalty hold
// back into the Hat once a turn closes, and keeping a sealed entry's restriction
// in sync so it survives the next round's refill.

import type { HatEntry, LocalEngineState } from './types'
import { activeTeamId } from './rotation'
import { shuffle } from './util'

/** An entry is drawable unless it is restricted from the active unit (ADR 0009). */
export function entryDrawable(
  state: LocalEngineState,
  entry: HatEntry,
): boolean {
  if (!entry.restrictedFromUnitId) {
    return true
  }
  return entry.restrictedFromUnitId !== activeTeamId(state)
}

export function nextDrawableHatIndex(state: LocalEngineState): number {
  return state.hat.findIndex((entry) => entryDrawable(state, entry))
}

/**
 * Draw the next drawable entry into the describer's hand, or clear the hand if
 * nothing the active unit may draw remains (drawable-empty).
 */
export function drawEntry(state: LocalEngineState): LocalEngineState {
  const idx = nextDrawableHatIndex(state)
  if (idx < 0) {
    return { ...state, currentEntry: null }
  }
  const entry = state.hat[idx]
  const hat = [...state.hat.slice(0, idx), ...state.hat.slice(idx + 1)]
  return { ...state, hat, currentEntry: entry }
}

/** Fold any penalty-held entries back into the Hat (shuffled) at turn close. */
export function mergePenaltyHold(state: LocalEngineState): LocalEngineState {
  if (state.penaltyHold.length === 0) {
    return state
  }
  return {
    ...state,
    hat: shuffle([...state.hat, ...state.penaltyHold]),
    penaltyHold: [],
  }
}

/**
 * Mirror a penalty restriction onto the sealed copy of an entry so the
 * restriction carries into the next round's Hat refill.
 */
export function syncSealedRestriction(
  state: LocalEngineState,
  entryId: string,
  unitId: string,
): LocalEngineState {
  return {
    ...state,
    sealedEntries: state.sealedEntries.map((entry) =>
      entry.id === entryId ? { ...entry, restrictedFromUnitId: unitId } : entry,
    ),
  }
}
