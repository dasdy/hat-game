// Fun-stats telemetry (issues 79, 80): per-Entry guessing timing and per-Player Describer awards,
// surfaced on the Finished screen. The client owns the clock for Local games (ADR 0006), so
// intervals are measured from the injected `now`; the tallies are folded from the CONFIRMED Turn
// recap log at confirm (ADR 0010), never from live provisional outcomes. Mirrors the online engine
// (server/telemetry.go); the two engines must agree where the data applies.
//
// Secrecy (ADR 0002, 0012): Entry text lives in the accumulator (keyed by text) and is assembled
// into the payload only at the Finished Stage, when the Game is over and every Entry is revealed.

import type { GameStats, StatCallout, StatSubject } from '../../game/protocol'
import type {
  DescriberTelemetry,
  EntryTelemetry,
  GameTelemetry,
  LocalEngineState,
} from './types'

export function emptyGameTelemetry(): GameTelemetry {
  return { entries: {}, describers: {} }
}

function emptyEntryTelemetry(): EntryTelemetry {
  return {
    sumGuessMs: 0,
    guessCount: 0,
    drawCount: 0,
    fastestGuessMs: null,
    slowestGuessMs: null,
    unguessedEnd: 0,
  }
}

function emptyDescriberTelemetry(): DescriberTelemetry {
  return { gotCount: 0, turnsDescribed: 0, keptLosingCount: 0 }
}

/** Deep-copy the accumulator so folds stay immutable (the engine is a pure reducer). */
function cloneTelemetry(telemetry: GameTelemetry): GameTelemetry {
  const entries: Record<string, EntryTelemetry> = {}
  for (const [text, stat] of Object.entries(telemetry.entries)) {
    entries[text] = { ...stat }
  }
  const describers: Record<string, DescriberTelemetry> = {}
  for (const [id, stat] of Object.entries(telemetry.describers)) {
    describers[id] = { ...stat }
  }
  return { entries, describers }
}

/**
 * Fold the CONFIRMED (post-revision) Turn recap log into the Game-wide telemetry. Called at
 * confirm before the log is cleared — reading the final log is what makes a recap correction
 * update the tallies (ADR 0010). Easy-mode discards leave no log row, so their in-hand interval is
 * not counted (surfaced metrics use Got-it intervals only). Mirrors Go `foldTurnTelemetry`.
 */
export function foldTurnTelemetry(state: LocalEngineState): GameTelemetry {
  const next = cloneTelemetry(state.telemetry)
  const describer = state.describerId
  if (describer) {
    const d = next.describers[describer] ?? emptyDescriberTelemetry()
    d.turnsDescribed++
    next.describers[describer] = d
  }
  for (const row of state.turnLog) {
    const entry = next.entries[row.text] ?? emptyEntryTelemetry()
    next.entries[row.text] = entry
    entry.drawCount++
    const ms = row.inHandMs ?? 0
    if (row.outcome === 'got') {
      entry.guessCount++
      entry.sumGuessMs += ms
      entry.fastestGuessMs =
        entry.fastestGuessMs == null ? ms : Math.min(entry.fastestGuessMs, ms)
      entry.slowestGuessMs =
        entry.slowestGuessMs == null ? ms : Math.max(entry.slowestGuessMs, ms)
      if (describer) {
        next.describers[describer].gotCount++
      }
    } else if (row.outcome === 'missed') {
      // The in-hand Entry returned to the Hat on the Turn timer expiring — the honest reading of
      // "kept losing the word" (there is no skip/dismiss, CLAUDE.md).
      if (describer) {
        next.describers[describer].keptLosingCount++
      }
    }
    // penalty / neutral: draw counted, no guess/award credit.
  }
  return next
}

/**
 * Record Entries still unguessed when a Round or the Game ends (issue 79). Called at a Round/Game
 * boundary after the Hat has settled; in normal play the Hat and Penalty hold are empty here, so
 * this is a no-op. Mirrors Go `captureUnguessedAtRoundEnd`.
 */
export function captureUnguessedAtRoundEnd(
  state: LocalEngineState,
): GameTelemetry {
  const next = cloneTelemetry(state.telemetry)
  for (const entry of [...state.hat, ...state.penaltyHold]) {
    const stat = next.entries[entry.text] ?? emptyEntryTelemetry()
    stat.unguessedEnd++
    next.entries[entry.text] = stat
  }
  return next
}

// Stat callout codes (issues 79, 80). Mirror the Go constants; the UI maps each to an icon + label.
const STAT_BEST_DESCRIBER = 'bestDescriber'
const STAT_KEPT_LOSING = 'keptLosing'
const STAT_FASTEST_GUESS = 'fastestGuess'
const STAT_SLOWEST_GUESS = 'slowestGuess'
const STAT_HARDEST_WORD = 'hardestWord'

function playerSubject(playerId: string): StatSubject {
  return { kind: 'player', playerId }
}

function entrySubject(text: string): StatSubject {
  return { kind: 'entry', text }
}

/** Entry texts in a stable order (sealed-pool order) so extremum ties come out deterministically. */
function sortedEntryTexts(state: LocalEngineState): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const entry of state.sealedEntries) {
    if (
      Object.hasOwn(state.telemetry.entries, entry.text) &&
      !seen.has(entry.text)
    ) {
      seen.add(entry.text)
      out.push(entry.text)
    }
  }
  for (const text of Object.keys(state.telemetry.entries)) {
    if (!seen.has(text)) {
      out.push(text)
    }
  }
  return out
}

function bestDescriberCallout(state: LocalEngineState): StatCallout | null {
  const ids = Object.keys(state.telemetry.describers).filter(
    (id) => state.telemetry.describers[id].gotCount > 0,
  )
  if (ids.length === 0) {
    return null
  }
  const ratio = (id: string) => {
    const stat = state.telemetry.describers[id]
    return stat.gotCount / Math.max(stat.turnsDescribed, 1)
  }
  const best = Math.max(...ids.map(ratio))
  const subjects: StatSubject[] = []
  let topGot = 0
  // Roster order for deterministic co-winner ordering.
  for (const player of state.players) {
    if (!Object.hasOwn(state.telemetry.describers, player.id)) {
      continue
    }
    const stat = state.telemetry.describers[player.id]
    if (stat.gotCount === 0) {
      continue
    }
    if (ratio(player.id) === best) {
      subjects.push(playerSubject(player.id))
      topGot = Math.max(topGot, stat.gotCount)
    }
  }
  if (subjects.length === 0) {
    return null
  }
  return {
    code: STAT_BEST_DESCRIBER,
    subjects,
    value: topGot,
    valueFormat: 'count',
  }
}

function keptLosingCallout(state: LocalEngineState): StatCallout | null {
  const best = Math.max(
    0,
    ...Object.values(state.telemetry.describers).map((s) => s.keptLosingCount),
  )
  if (best === 0) {
    return null
  }
  const subjects: StatSubject[] = []
  for (const player of state.players) {
    if (
      Object.hasOwn(state.telemetry.describers, player.id) &&
      state.telemetry.describers[player.id].keptLosingCount === best
    ) {
      subjects.push(playerSubject(player.id))
    }
  }
  if (subjects.length === 0) {
    return null
  }
  return { code: STAT_KEPT_LOSING, subjects, value: best, valueFormat: 'count' }
}

function extremumGuessCallout(
  state: LocalEngineState,
  code: string,
  fastest: boolean,
): StatCallout | null {
  const texts = sortedEntryTexts(state)
  const guessMs = (text: string): number | null => {
    const stat = state.telemetry.entries[text]
    if (stat.guessCount === 0) {
      return null
    }
    return fastest ? stat.fastestGuessMs : stat.slowestGuessMs
  }
  let best: number | null = null
  for (const text of texts) {
    const ms = guessMs(text)
    if (ms == null) {
      continue
    }
    if (best == null || (fastest ? ms < best : ms > best)) {
      best = ms
    }
  }
  if (best == null) {
    return null
  }
  const subjects = texts
    .filter((text) => guessMs(text) === best)
    .map((text) => entrySubject(text))
  return { code, subjects, value: best, valueFormat: 'durationMs' }
}

function hardestWordCallout(state: LocalEngineState): StatCallout | null {
  const texts = sortedEntryTexts(state)
  const avg = (text: string): number | null => {
    const stat = state.telemetry.entries[text]
    if (stat.guessCount === 0) {
      return null
    }
    return stat.sumGuessMs / stat.guessCount
  }
  let best: number | null = null
  for (const text of texts) {
    const value = avg(text)
    if (value == null) {
      continue
    }
    if (best == null || value > best) {
      best = value
    }
  }
  if (best == null) {
    return null
  }
  const subjects = texts
    .filter((text) => avg(text) === best)
    .map((text) => entrySubject(text))
  return {
    code: STAT_HARDEST_WORD,
    subjects,
    value: best,
    valueFormat: 'durationMs',
  }
}

/**
 * Assemble the Finished-screen stats/awards payload from the folded telemetry (issues 79, 80).
 * Returns null when there is nothing to show (a degenerate Game), so the field is omitted. Ties
 * surface as co-winners. Mirrors Go `buildGameStats`.
 */
export function buildGameStats(state: LocalEngineState): GameStats | null {
  const callouts = [
    bestDescriberCallout(state),
    keptLosingCallout(state),
    extremumGuessCallout(state, STAT_FASTEST_GUESS, true),
    extremumGuessCallout(state, STAT_SLOWEST_GUESS, false),
    hardestWordCallout(state),
  ].filter((callout): callout is StatCallout => callout != null)
  if (callouts.length === 0) {
    return null
  }
  return { callouts }
}
