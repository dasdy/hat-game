import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  advanceIntermissions,
  expireTurns,
  fromPersisted,
  toPersisted,
  toSnapshot,
  type LocalEngineState,
} from './localEngine'
import { buildGameStats } from './engine/telemetry'
import {
  fakeLocalStorage,
  apply,
  confirmRecap,
  reachPlay,
  BASE_NOW,
  reachRoundIntermission,
} from './localEngine.test-helpers'

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeLocalStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('localEngine fun-stats telemetry (issues 79, 80)', () => {
  function startedTurn(
    state: LocalEngineState,
    now = BASE_NOW,
  ): LocalEngineState {
    const s = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: state.describerId } },
      now,
    )
    return apply(s, { type: 'startTurn' }, now)
  }

  it('records per-Entry guess intervals and Describer awards at confirm', () => {
    let state = startedTurn(reachPlay(['космодром', 'бутерброд']))
    const describer = state.describerId
    const first = state.currentEntry?.text ?? ''
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 700)
    const second = state.currentEntry?.text ?? ''
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 3000)
    // The Hat emptied mid-Turn → recap; the fold happens on confirm.
    state = confirmRecap(state, BASE_NOW + 3000)

    expect(state.telemetry.entries[first]).toMatchObject({
      guessCount: 1,
      sumGuessMs: 700,
      fastestGuessMs: 700,
      slowestGuessMs: 700,
    })
    // Second Entry was drawn at +700 and guessed at +3000 → 2300ms in hand.
    expect(state.telemetry.entries[second].sumGuessMs).toBe(2300)
    expect(state.telemetry.describers[describer]).toMatchObject({
      gotCount: 2,
      turnsDescribed: 1,
    })
  })

  it('folds the CONFIRMED outcome, not the live one (missed → got correction)', () => {
    let state = startedTurn(reachPlay(['only']))
    const describer = state.describerId
    const entryId = state.currentEntry?.id ?? ''
    // Time out with the Entry in hand → an editable missed recap row.
    const timeout = (state.deadline ?? BASE_NOW) + 1000
    state = expireTurns(state, timeout).state
    state = apply(
      state,
      {
        type: 'reviseTurnOutcome',
        payload: { revisions: [{ entryId, outcome: 'got' }] },
      },
      timeout,
    )
    state = apply(state, { type: 'confirmTurnRecap' }, timeout)

    expect(state.telemetry.entries.only.guessCount).toBe(1)
    expect(state.telemetry.describers[describer]).toMatchObject({
      gotCount: 1,
      sumGotMs: 61000,
    })
  })

  it('excludes a penalized (held) Entry from the guess metrics', () => {
    let state = startedTurn(reachPlay(['космодром', 'бутерброд'], 'hard'))
    const penalized = state.currentEntry?.text ?? ''
    state = apply(state, { type: 'penalty' }, BASE_NOW + 900)
    // End the Turn; the other Entry times out as a missed row.
    const timeout = (state.deadline ?? BASE_NOW) + 1000
    state = expireTurns(state, timeout).state
    state = apply(state, { type: 'confirmTurnRecap' }, timeout)

    expect(state.telemetry.entries[penalized]).toMatchObject({
      guessCount: 0,
      drawCount: 1,
    })
  })

  it('never counts an Easy discard as a Butterfingers fumble', () => {
    let state = startedTurn(reachPlay(['космодром', 'бутерброд'])) // Easy default
    // A discard costs nothing (ADR 0014), so it must not earn the fumble award either.
    state = apply(state, { type: 'penalty' }, BASE_NOW + 1000)
    state = apply(state, { type: 'penalty' }, BASE_NOW + 2000)
    const fumbles = Object.values(state.telemetry.describers).map(
      (stat) => stat.penaltyCount,
    )
    expect(fumbles.every((count) => count === 0)).toBe(true)
  })

  it('folds a Hard penalty into Butterfingers and drops one reverted to Got it', () => {
    let state = startedTurn(reachPlay(['космодром', 'бутерброд'], 'hard'))
    const describer = state.describerId
    const penalizedId = state.currentEntry?.id ?? ''
    state = apply(state, { type: 'penalty' }, BASE_NOW + 900)
    const timeout = (state.deadline ?? BASE_NOW) + 1000
    state = expireTurns(state, timeout).state
    // Confirm as-is: the Hard penalty folds into the fumble tally.
    const folded = apply(state, { type: 'confirmTurnRecap' }, timeout)
    expect(folded.telemetry.describers[describer].penaltyCount).toBe(1)

    // Reverting the penalty to Got it before confirm drops the fumble (folds from the CONFIRMED log).
    const reverted = apply(
      apply(
        state,
        {
          type: 'reviseTurnOutcome',
          payload: { revisions: [{ entryId: penalizedId, outcome: 'got' }] },
        },
        timeout,
      ),
      { type: 'confirmTurnRecap' },
      timeout,
    )
    expect(reverted.telemetry.describers[describer].penaltyCount).toBe(0)
  })

  it('builds the new player awards (Word Machine, Lightning Guesser, Butterfingers)', () => {
    const base = reachPlay(['a', 'b'])
    const [p0, p1] = base.players
    // p0: most words (3) + fastest guesser (avg 500ms); p1: most fumbles (3).
    const state: LocalEngineState = {
      ...base,
      telemetry: {
        entries: {},
        describers: {
          [p0.id]: {
            gotCount: 3,
            turnsDescribed: 1,
            sumGotMs: 3000,
            guessedCount: 2,
            sumGuessedMs: 1000,
            penaltyCount: 0,
            minGotRemainingMs: 0,
          },
          [p1.id]: {
            gotCount: 1,
            turnsDescribed: 2,
            sumGotMs: 5000,
            guessedCount: 1,
            sumGuessedMs: 4000,
            penaltyCount: 3,
            minGotRemainingMs: 0,
          },
        },
      },
    }
    const callouts = buildGameStats(state)?.callouts ?? []
    const byCode = Object.fromEntries(callouts.map((c) => [c.code, c]))
    expect(byCode.wordMachine.subjects[0]).toMatchObject({
      kind: 'player',
      playerId: p0.id,
    })
    expect(byCode.wordMachine.value).toBe(3)
    expect(byCode.lightningGuesser.subjects[0]).toMatchObject({
      playerId: p0.id,
    })
    expect(byCode.lightningGuesser.value).toBe(500)
    expect(byCode.butterfingers.subjects[0]).toMatchObject({
      playerId: p1.id,
    })
    expect(byCode.butterfingers.value).toBe(3)
  })

  it('builds Clutch (min remaining) and Tough Cookie (most attempts)', () => {
    const base = reachPlay(['a', 'b', 'c'])
    const [p0, p1] = base.players
    const entry = (drawCount: number) => ({
      sumGuessMs: 0,
      guessCount: 0,
      drawCount,
      fastestGuessMs: null,
      slowestGuessMs: null,
      unguessedEnd: 0,
    })
    const describer = (gotCount: number, minGotRemainingMs: number) => ({
      gotCount,
      turnsDescribed: 1,
      sumGotMs: 0,
      guessedCount: 0,
      sumGuessedMs: 0,
      penaltyCount: 0,
      minGotRemainingMs,
    })
    const state: LocalEngineState = {
      ...base,
      telemetry: {
        entries: { a: entry(3), b: entry(5), c: entry(4) },
        describers: {
          [p0.id]: describer(3, 500), // clutchest buzzer-beater
          [p1.id]: describer(2, 4000),
        },
      },
    }
    const callouts = buildGameStats(state)?.callouts ?? []
    const byCode = Object.fromEntries(callouts.map((c) => [c.code, c]))
    expect(byCode.clutch.subjects[0]).toMatchObject({ playerId: p0.id })
    expect(byCode.clutch.value).toBe(500)
    expect(byCode.toughCookie.subjects[0]).toMatchObject({
      kind: 'entry',
      text: 'b',
    })
    expect(byCode.toughCookie.value).toBe(5)
  })

  it('captures the least remaining clock at a live Got it for Clutch', () => {
    let state = startedTurn(reachPlay(['космодром', 'бутерброд']))
    const describer = state.describerId
    const deadline = state.deadline ?? 0
    // Looser got first (more time left), then the tighter one empties the Hat into recap.
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 500)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 3000)
    const confirmed = apply(
      state,
      { type: 'confirmTurnRecap' },
      BASE_NOW + 3000,
    )
    expect(confirmed.telemetry.describers[describer].minGotRemainingMs).toBe(
      deadline - (BASE_NOW + 3000),
    )
  })

  it('surfaces stats on the Finished snapshot', () => {
    let state = reachPlay(['космодром', 'бутерброд'])
    let now = BASE_NOW
    for (let round = 1; round <= 3; round++) {
      state = reachRoundIntermission(state, '', now)
      if (round < 3) {
        state = advanceIntermissions(
          state,
          (state.intermissionUntil ?? 0) + 1000,
        ).state
        now += 20_000
      }
    }
    expect(state.stage).toBe('finished')
    const snapshot = toSnapshot(state, state.hostId)
    expect(snapshot.stats?.callouts.length).toBeGreaterThan(0)
    // Best Describer is a per-Player award and resolves against the roster.
    const best = snapshot.stats?.callouts.find(
      (c) => c.code === 'bestDescriber',
    )
    expect(best?.subjects[0].kind).toBe('player')
  })

  it('omits stats before the Finished stage (secrecy boundary)', () => {
    const state = startedTurn(reachPlay(['космодром']))
    const snapshot = toSnapshot(state, state.describerId)
    expect(snapshot.stats).toBeUndefined()
  })

  it('round-trips telemetry through persistence and defaults old payloads to empty', () => {
    let state = startedTurn(reachPlay(['космодром', 'бутерброд']))
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 500)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1500)
    state = confirmRecap(state, BASE_NOW + 1500)

    const restored = fromPersisted(toPersisted(state))
    expect(restored.telemetry).toEqual(state.telemetry)

    // A pre-telemetry persisted payload upcasts to empty maps, not undefined.
    const legacy = { ...toPersisted(state) }
    delete (legacy as { telemetry?: unknown }).telemetry
    const upcast = fromPersisted(legacy)
    expect(upcast.telemetry).toEqual({ entries: {}, describers: {} })
  })
})
