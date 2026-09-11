// Fun-stats telemetry (issues 79, 80): per-Entry guessing timing and per-Player Describer awards,
// surfaced on the Finished screen. The client owns the clock for Local games (ADR 0006), so
// intervals are measured from the injected `now`; the tallies are folded from the CONFIRMED Turn
// recap log at confirm (ADR 0010), never from live provisional outcomes. Mirrors the online engine
// (server/domain/telemetry.go); the two engines must agree where the data applies.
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
  return {
    gotCount: 0,
    turnsDescribed: 0,
    sumGotMs: 0,
    guessedCount: 0,
    sumGuessedMs: 0,
    penaltyCount: 0,
    minGotRemainingMs: 0,
  }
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
 * Credit one Easy-mode discard to a Describer's fumble tally (Butterfingers). Easy discards leave no
 * recap-log row, so — unlike Hard-mode penalties, which fold at confirm — the discard command calls
 * this live. Returns a new telemetry (immutable). Mirrors the Go describerStat(id).PenaltyCount++ in
 * Registry.Penalty's Easy branch.
 */
export function creditDiscard(
  telemetry: GameTelemetry,
  describerId: string,
): GameTelemetry {
  const next = cloneTelemetry(telemetry)
  const d = next.describers[describerId] ?? emptyDescriberTelemetry()
  d.penaltyCount++
  next.describers[describerId] = d
  return next
}

/**
 * Fold the CONFIRMED (post-revision) Turn recap log into the Game-wide telemetry. Called at
 * confirm before the log is cleared — reading the final log is what makes a recap correction
 * update the tallies (ADR 0010). Easy-mode discards leave no log row, so their in-hand interval is
 * not counted (surfaced metrics use Got-it intervals only). Mirrors Go `gameTelemetry.foldTurn`.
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
        const d = next.describers[describer]
        d.gotCount++
        d.sumGotMs += ms
        // Clutch (issue 85): least clock left at a confirmed Got it. Only live gots carry a positive
        // remainingMs; a recap-credited missed→got row has none and is skipped.
        const remaining = row.remainingMs ?? 0
        if (
          remaining > 0 &&
          (d.minGotRemainingMs === 0 || remaining < d.minGotRemainingMs)
        ) {
          d.minGotRemainingMs = remaining
        }
      }
      // Free-for-all credits a specific Guesser (empty in Teams); folds into Sharpest Guesser
      // (count) and Lightning Guesser (average time).
      if (row.guesserId) {
        const g = next.describers[row.guesserId] ?? emptyDescriberTelemetry()
        next.describers[row.guesserId] = g
        g.guessedCount++
        g.sumGuessedMs += ms
      }
    } else if (row.outcome === 'penalty' && describer) {
      // Hard-mode Penalty: credit the fumble to the describing Player (Butterfingers). Folded from
      // the confirmed log so a recap correction (penalty→got/neutral) stops counting it. Easy-mode
      // discards have no log row and are counted live in the discard command instead.
      next.describers[describer].penaltyCount++
    }
    // missed / neutral: draw counted, no guess/award credit. A missed row is the Turn timer
    // expiring on the in-hand Entry — with no skip/dismiss that is nearly every Turn.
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
const STAT_QUICKEST_DESCRIBER = 'quickestDescriber'
const STAT_SHARPEST_GUESSER = 'sharpestGuesser'
const STAT_HARDEST_WORKER = 'hardestWorker'
const STAT_WORD_MACHINE = 'wordMachine'
const STAT_LIGHTNING_GUESSER = 'lightningGuesser'
const STAT_BUTTERFINGERS = 'butterfingers'
const STAT_CLUTCH = 'clutch'
const STAT_FASTEST_GUESS = 'fastestGuess'
const STAT_SLOWEST_GUESS = 'slowestGuess'
const STAT_HARDEST_WORD = 'hardestWord'
const STAT_TOUGH_COOKIE = 'toughCookie'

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

/**
 * Quickest Describer: lowest average in-hand time across the Entries guessed while this Player
 * described. Co-winners share the top (min) average; the value is that average in ms.
 */
function quickestDescriberCallout(state: LocalEngineState): StatCallout | null {
  const avg = (id: string): number | null => {
    const stat = state.telemetry.describers[id]
    return stat.gotCount === 0 ? null : stat.sumGotMs / stat.gotCount
  }
  let best: number | null = null
  for (const id of Object.keys(state.telemetry.describers)) {
    const value = avg(id)
    if (value != null && (best == null || value < best)) {
      best = value
    }
  }
  if (best == null) {
    return null
  }
  const subjects: StatSubject[] = []
  for (const player of state.players) {
    if (
      Object.hasOwn(state.telemetry.describers, player.id) &&
      avg(player.id) === best
    ) {
      subjects.push(playerSubject(player.id))
    }
  }
  if (subjects.length === 0) {
    return null
  }
  return {
    code: STAT_QUICKEST_DESCRIBER,
    subjects,
    value: best,
    valueFormat: 'durationMs',
  }
}

/**
 * Sharpest Guesser: most Got it credited to a Player as Guesser. Only Free-for-all attributes a
 * Guesser (ADR 0008), so in Teams every guessedCount is 0 and this callout is omitted.
 */
function sharpestGuesserCallout(state: LocalEngineState): StatCallout | null {
  const best = Math.max(
    0,
    ...Object.values(state.telemetry.describers).map((s) => s.guessedCount),
  )
  if (best === 0) {
    return null
  }
  const subjects: StatSubject[] = []
  for (const player of state.players) {
    if (
      Object.hasOwn(state.telemetry.describers, player.id) &&
      state.telemetry.describers[player.id].guessedCount === best
    ) {
      subjects.push(playerSubject(player.id))
    }
  }
  if (subjects.length === 0) {
    return null
  }
  return {
    code: STAT_SHARPEST_GUESSER,
    subjects,
    value: best,
    valueFormat: 'count',
  }
}

/** Hardest Worker: most Turns described. Co-winners share the top count. */
function hardestWorkerCallout(state: LocalEngineState): StatCallout | null {
  const best = Math.max(
    0,
    ...Object.values(state.telemetry.describers).map((s) => s.turnsDescribed),
  )
  if (best === 0) {
    return null
  }
  const subjects: StatSubject[] = []
  for (const player of state.players) {
    if (
      Object.hasOwn(state.telemetry.describers, player.id) &&
      state.telemetry.describers[player.id].turnsDescribed === best
    ) {
      subjects.push(playerSubject(player.id))
    }
  }
  if (subjects.length === 0) {
    return null
  }
  return {
    code: STAT_HARDEST_WORKER,
    subjects,
    value: best,
    valueFormat: 'count',
  }
}

/**
 * Word Machine: most Entries landed as Describer, by RAW count (Best Describer normalizes per Turn;
 * this rewards sheer volume, often a different Player). Co-winners share the top count.
 */
function wordMachineCallout(state: LocalEngineState): StatCallout | null {
  const best = Math.max(
    0,
    ...Object.values(state.telemetry.describers).map((s) => s.gotCount),
  )
  if (best === 0) {
    return null
  }
  const subjects: StatSubject[] = []
  for (const player of state.players) {
    if (
      Object.hasOwn(state.telemetry.describers, player.id) &&
      state.telemetry.describers[player.id].gotCount === best
    ) {
      subjects.push(playerSubject(player.id))
    }
  }
  if (subjects.length === 0) {
    return null
  }
  return {
    code: STAT_WORD_MACHINE,
    subjects,
    value: best,
    valueFormat: 'count',
  }
}

/**
 * Lightning Guesser: lowest average in-hand time across the Entries this Player guessed as Guesser.
 * Only Free-for-all attributes a Guesser (ADR 0008), so in Teams every guessedCount is 0 and this
 * is omitted. Co-winners share the top (min) average; the value is that average in ms.
 */
function lightningGuesserCallout(state: LocalEngineState): StatCallout | null {
  const avg = (id: string): number | null => {
    const stat = state.telemetry.describers[id]
    return stat.guessedCount === 0
      ? null
      : stat.sumGuessedMs / stat.guessedCount
  }
  let best: number | null = null
  for (const id of Object.keys(state.telemetry.describers)) {
    const value = avg(id)
    if (value != null && (best == null || value < best)) {
      best = value
    }
  }
  if (best == null) {
    return null
  }
  const subjects: StatSubject[] = []
  for (const player of state.players) {
    if (
      Object.hasOwn(state.telemetry.describers, player.id) &&
      avg(player.id) === best
    ) {
      subjects.push(playerSubject(player.id))
    }
  }
  if (subjects.length === 0) {
    return null
  }
  return {
    code: STAT_LIGHTNING_GUESSER,
    subjects,
    value: best,
    valueFormat: 'durationMs',
  }
}

/**
 * Butterfingers: most fumbles (Hard-mode Penalties or Easy-mode discards; see
 * DescriberTelemetry.penaltyCount). Omitted when nobody fumbled. Co-winners share the top count.
 */
function butterfingersCallout(state: LocalEngineState): StatCallout | null {
  const best = Math.max(
    0,
    ...Object.values(state.telemetry.describers).map((s) => s.penaltyCount),
  )
  if (best === 0) {
    return null
  }
  const subjects: StatSubject[] = []
  for (const player of state.players) {
    if (
      Object.hasOwn(state.telemetry.describers, player.id) &&
      state.telemetry.describers[player.id].penaltyCount === best
    ) {
      subjects.push(playerSubject(player.id))
    }
  }
  if (subjects.length === 0) {
    return null
  }
  return {
    code: STAT_BUTTERFINGERS,
    subjects,
    value: best,
    valueFormat: 'count',
  }
}

/**
 * Clutch: the Player who landed a word with the least clock left — coolest under pressure (issue
 * 85). Only confirmed live gots carry a positive remaining; co-winners share the top (min) value.
 */
function clutchCallout(state: LocalEngineState): StatCallout | null {
  let best: number | null = null
  for (const stat of Object.values(state.telemetry.describers)) {
    if (
      stat.minGotRemainingMs > 0 &&
      (best == null || stat.minGotRemainingMs < best)
    ) {
      best = stat.minGotRemainingMs
    }
  }
  if (best == null) {
    return null
  }
  const subjects: StatSubject[] = []
  for (const player of state.players) {
    if (
      Object.hasOwn(state.telemetry.describers, player.id) &&
      state.telemetry.describers[player.id].minGotRemainingMs === best
    ) {
      subjects.push(playerSubject(player.id))
    }
  }
  if (subjects.length === 0) {
    return null
  }
  return { code: STAT_CLUTCH, subjects, value: best, valueFormat: 'durationMs' }
}

/**
 * Tough Cookie: the Entry drawn the most times across the Game — the word that kept coming back
 * (issue 85). Uses the drawCount attempt tally. Co-winners share the top count.
 */
function toughCookieCallout(state: LocalEngineState): StatCallout | null {
  const texts = sortedEntryTexts(state)
  let best = 0
  for (const text of texts) {
    best = Math.max(best, state.telemetry.entries[text].drawCount)
  }
  if (best === 0) {
    return null
  }
  const subjects = texts
    .filter((text) => state.telemetry.entries[text].drawCount === best)
    .map((text) => entrySubject(text))
  return {
    code: STAT_TOUGH_COOKIE,
    subjects,
    value: best,
    valueFormat: 'count',
  }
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
    quickestDescriberCallout(state),
    sharpestGuesserCallout(state),
    hardestWorkerCallout(state),
    wordMachineCallout(state),
    lightningGuesserCallout(state),
    clutchCallout(state),
    butterfingersCallout(state),
    extremumGuessCallout(state, STAT_FASTEST_GUESS, true),
    extremumGuessCallout(state, STAT_SLOWEST_GUESS, false),
    hardestWordCallout(state),
    toughCookieCallout(state),
  ].filter((callout): callout is StatCallout => callout != null)
  if (callouts.length === 0) {
    return null
  }
  return { callouts }
}
