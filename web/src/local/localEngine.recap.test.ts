import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  advanceIntermissions,
  expireTurns,
  fromPersisted,
  toPersisted,
  toSnapshot,
  type LocalEngineState,
} from './localEngine'
import type { PenaltyMode } from '../game/protocol'
import {
  fakeLocalStorage,
  apply,
  expectReject,
  confirmRecap,
  reachPlay,
  reachThreePlayerFFAPlay,
  BASE_NOW,
} from './localEngine.test-helpers'

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeLocalStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('localEngine turn recap', () => {
  /** Reach a live one-Entry Teams Turn with the Describer activated (recap is one tap away). */
  function reachSingleEntryTurn(
    penaltyMode: PenaltyMode = 'easy',
  ): LocalEngineState {
    let state = reachPlay(['Marie Curie'], penaltyMode)
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    return apply(state, { type: 'startTurn' }, BASE_NOW)
  }

  it('enters recap on timer expiry without advancing rotation', () => {
    let state = reachPlay()
    const teamA = state.teams[0].id
    const teamB = state.teams[1].id
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    const timeout = BASE_NOW + state.turnDurationSec * 1000 + 1000
    state = expireTurns(state, timeout).state

    // Rotation paused: still the same Describer / active unit until confirm.
    expect(state.inRecap).toBe(true)
    expect(state.describerId).toBe(describer)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamA)
    expect(toSnapshot(state, describer).turn?.phase).toBe('recap')

    state = confirmRecap(state, timeout)
    expect(state.inRecap).toBe(false)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamB)
  })

  it('enters recap when the Hat empties mid-Turn without advancing rotation', () => {
    let state = reachSingleEntryTurn()
    const describer = state.describerId
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    expect(state.inRecap).toBe(true)
    expect(state.recapReason).toBe('hatEmpty')
    expect(state.intermissionUntil).toBeNull()
    expect(state.describerId).toBe(describer)
  })

  it('recomputes score when a Got it is revised to a Penalty on confirm', () => {
    let state = reachSingleEntryTurn('hard')
    const teamA = state.teams[0].id
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    expect(state.scores[teamA]).toBe(1)
    expect(state.inRecap).toBe(true)

    const entryId = state.turnLog[0].entryId
    state = apply(state, {
      type: 'reviseTurnOutcome',
      payload: { revisions: [{ entryId, outcome: 'penalty' }] },
    })
    // Live Scores track the revised preview before confirm.
    expect(state.scores[teamA]).toBe(-1)

    state = apply(state, { type: 'confirmTurnRecap' })
    expect(state.scores[teamA]).toBe(-1)
    // The penalized Entry returns to the Hat, so the Round continues (rotation advances).
    expect(state.hat).toHaveLength(1)
    expect(state.intermissionUntil).toBeNull()
    expect(state.round).toBe(1)
  })

  it('recomputes score when a Penalty is revised to a Got it on confirm', () => {
    let state = reachPlay(['first', 'second'], 'hard')
    const teamA = state.teams[0].id
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(state, { type: 'penalty' }, BASE_NOW + 1000)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 2000)
    expect(state.inRecap).toBe(true)
    expect(state.scores[teamA]).toBe(0) // −1 penalty + 1 got

    const penaltyRowId = state.turnLog.find(
      (row) => row.outcome === 'penalty',
    )?.entryId
    expect(penaltyRowId).toBeTruthy()
    state = apply(state, {
      type: 'reviseTurnOutcome',
      payload: { revisions: [{ entryId: penaltyRowId ?? '', outcome: 'got' }] },
    })
    expect(state.scores[teamA]).toBe(2) // both Entries now Got it

    state = apply(state, { type: 'confirmTurnRecap' })
    expect(state.scores[teamA]).toBe(2)
    // No Penalty rows left: nothing returns to the Hat.
    expect(state.penaltyHold).toHaveLength(0)
    // The Turn had entered recap as `turnEnded` (a Penalty was held) with the reason `hatEmpty`.
    // Revising it to Got it empties the Hat, so confirm re-evaluates the boundary and — because the
    // Hat emptied mid-Turn — carries the leftover time over to the same unit into Round 2 (issue 75,
    // ADR 0016), refilling the Hat rather than opening an intermission.
    expect(state.round).toBe(2)
    expect(state.hat).toHaveLength(2)
    expect(state.intermissionUntil).toBeNull()
    expect(state.turnActive).toBe(false)
    expect(state.carryRemainingMs).toBeGreaterThan(0)
  })

  it('finishes the Game when a final-Round Penalty revised to Got it empties the Hat', () => {
    let state = reachPlay(['first', 'second'], 'hard')
    let now = BASE_NOW
    // Fast-forward to the final Round: each Round, one Turn clears both Entries.
    for (let round = 1; round < 3; round += 1) {
      state = apply(
        state,
        { type: 'activatePlayer', payload: { playerId: state.describerId } },
        now,
      )
      state = apply(state, { type: 'startTurn' }, now)
      state = apply(state, { type: 'gotIt' }, now + 1000)
      state = apply(state, { type: 'gotIt' }, now + 2000)
      state = confirmRecap(state, now + 2000)
      state = advanceIntermissions(
        state,
        (state.intermissionUntil ?? 0) + 1000,
      ).state
      now += 20_000
    }
    expect(state.round).toBe(3)

    const teamA = state.teams[0].id
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: state.describerId } },
      now,
    )
    state = apply(state, { type: 'startTurn' }, now)
    state = apply(state, { type: 'penalty' }, now + 1000)
    state = apply(state, { type: 'gotIt' }, now + 2000)
    expect(state.inRecap).toBe(true)

    const penaltyRowId = state.turnLog.find(
      (row) => row.outcome === 'penalty',
    )?.entryId
    state = apply(state, {
      type: 'reviseTurnOutcome',
      payload: { revisions: [{ entryId: penaltyRowId ?? '', outcome: 'got' }] },
    })
    state = apply(state, { type: 'confirmTurnRecap' })
    // Empty Hat on the final Round: the Game finishes rather than stalling on a
    // rotation into a Turn that would fail HAT_EMPTY.
    expect(state.stage).toBe('finished')
    expect(state.hat).toHaveLength(0)
    expect(state.scores[teamA]).toBeGreaterThan(0)
  })

  it('revises the credited Guesser in FFA and rejects an invalid credit', () => {
    let state = reachThreePlayerFFAPlay(['word'])
    const [host, theo, iris] = state.players
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: host.id } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(
      state,
      { type: 'gotIt', payload: { guesserId: theo.id } },
      BASE_NOW + 1000,
    )
    expect(state.inRecap).toBe(true)
    expect(state.scores[host.id]).toBe(2)
    expect(state.scores[theo.id]).toBe(1)

    const entryId = state.turnLog[0].entryId
    // Crediting the Describer themselves is invalid.
    expectReject(
      state,
      {
        type: 'reviseTurnOutcome',
        payload: {
          revisions: [{ entryId, outcome: 'got', guesserId: host.id }],
        },
      },
      'INVALID_CREDIT',
    )

    state = apply(state, {
      type: 'reviseTurnOutcome',
      payload: {
        revisions: [{ entryId, outcome: 'got', guesserId: iris.id }],
      },
    })
    state = apply(state, { type: 'confirmTurnRecap' })
    expect(state.scores[host.id]).toBe(2)
    expect(state.scores[iris.id]).toBe(1)
    expect(state.scores[theo.id]).toBe(0)
  })

  it('reverses a Got it award and returns the Entry to the Hat on Got it→neutral', () => {
    let state = reachSingleEntryTurn()
    const teamA = state.teams[0].id
    const teamB = state.teams[1].id
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    expect(state.scores[teamA]).toBe(1)
    expect(state.inRecap).toBe(true)

    const entryId = state.turnLog[0].entryId
    state = apply(state, {
      type: 'reviseTurnOutcome',
      payload: { revisions: [{ entryId, outcome: 'neutral' }] },
    })
    // Live Scores track the reversed preview before confirm.
    expect(state.scores[teamA]).toBe(0)

    state = apply(state, { type: 'confirmTurnRecap' })
    expect(state.scores[teamA]).toBe(0)
    // The neutral Entry returns to the Hat, so the Round continues (rotation advances).
    expect(state.hat).toHaveLength(1)
    expect(state.intermissionUntil).toBeNull()
    expect(state.round).toBe(1)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamB)
  })

  it('reverses a Penalty −1 and returns the Entry unrestricted on Penalty→neutral', () => {
    let state = reachPlay(['Marie Curie'], 'hard')
    const teamA = state.teams[0].id
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(state, { type: 'penalty' }, BASE_NOW + 1000)
    expect(state.inRecap).toBe(true)
    expect(state.scores[teamA]).toBe(-1)
    expect(state.penaltyHold).toHaveLength(1)

    const entryId = state.turnLog[0].entryId
    state = apply(state, {
      type: 'reviseTurnOutcome',
      payload: { revisions: [{ entryId, outcome: 'neutral' }] },
    })
    expect(state.scores[teamA]).toBe(0)

    state = apply(state, { type: 'confirmTurnRecap' })
    expect(state.scores[teamA]).toBe(0)
    expect(state.penaltyHold).toHaveLength(0)
    expect(state.hat).toHaveLength(1)
    // Penalized Entries carry no draw restriction (ADR 0018); the Entry simply returns to the Hat.
    expect(state.hat.some((e) => e.id === entryId)).toBe(true)
  })

  it('reverses Describer and Guesser credit on an FFA Got it→neutral', () => {
    let state = reachThreePlayerFFAPlay(['word'])
    const [host, theo] = state.players
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: host.id } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(
      state,
      { type: 'gotIt', payload: { guesserId: theo.id } },
      BASE_NOW + 1000,
    )
    expect(state.scores[host.id]).toBe(2)
    expect(state.scores[theo.id]).toBe(1)

    const entryId = state.turnLog[0].entryId
    state = apply(state, {
      type: 'reviseTurnOutcome',
      payload: { revisions: [{ entryId, outcome: 'neutral' }] },
    })
    state = apply(state, { type: 'confirmTurnRecap' })
    expect(state.scores[host.id]).toBe(0)
    expect(state.scores[theo.id]).toBe(0)
    expect(state.hat).toHaveLength(1)
  })

  it('scopes the recap log to the Describer only (ADR 0002)', () => {
    let state = reachSingleEntryTurn()
    const describer = state.describerId
    const guesser = state.players.find((player) => player.id !== describer)
    if (!guesser) {
      throw new Error('expected guesser')
    }
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)

    const describerView = toSnapshot(state, describer)
    const guesserView = toSnapshot(state, guesser.id)
    expect(describerView.turn?.phase).toBe('recap')
    expect(describerView.turnRecap?.log).toHaveLength(1)
    expect(describerView.turnRecap?.log?.[0].text).toBe('Marie Curie')
    // Everyone tab stays passive: aggregate totals, never the Entry text.
    expect(guesserView.turnRecap).toBeTruthy()
    expect(guesserView.turnRecap?.log).toBeUndefined()
    // Client owns the clock (ADR 0006): no recap deadline locally.
    expect(describerView.recapDeadline).toBeUndefined()
    expect(describerView.turn?.recapDeadline).toBeUndefined()
  })

  it('rejects recap commands outside recap and from non-Describers', () => {
    let state = reachSingleEntryTurn()
    const describer = state.describerId
    const guesser = state.players.find((player) => player.id !== describer)
    if (!guesser) {
      throw new Error('expected guesser')
    }
    // In progress, not yet in recap.
    expectReject(state, { type: 'confirmTurnRecap' }, 'NOT_IN_RECAP')
    expectReject(
      state,
      { type: 'reviseTurnOutcome', payload: { revisions: [] } },
      'NOT_IN_RECAP',
    )

    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    const entryId = state.turnLog[0].entryId
    // Only the Describer may confirm/revise (recap is Describer-scoped, ADR 0007).
    const asGuesser = { ...state, activePlayerId: guesser.id }
    expectReject(asGuesser, { type: 'confirmTurnRecap' }, 'NOT_DESCRIBER')

    // A "missed" row cannot be edited; an unknown Entry and a bad outcome are rejected.
    expectReject(
      state,
      {
        type: 'reviseTurnOutcome',
        payload: { revisions: [{ entryId, outcome: 'missed' }] },
      },
      'INVALID_OUTCOME',
    )
    expectReject(
      state,
      {
        type: 'reviseTurnOutcome',
        payload: { revisions: [{ entryId: 'nope', outcome: 'got' }] },
      },
      'ENTRY_NOT_FOUND',
    )
  })

  it('credits a missed row reclassified to Got it and ends the Round (issue 68)', () => {
    let state = reachSingleEntryTurn()
    const teamA = state.teamOrder[state.activeTeamIdx]
    const timeout = BASE_NOW + state.turnDurationSec * 1000 + 1000
    state = expireTurns(state, timeout).state
    const missed = state.turnLog.find((row) => row.outcome === 'missed')
    expect(missed).toBeTruthy()

    // The Guessers called it out right as the clock hit zero: the Describer marks it Got it.
    state = apply(
      state,
      {
        type: 'reviseTurnOutcome',
        payload: {
          revisions: [{ entryId: missed?.entryId ?? '', outcome: 'got' }],
        },
      },
      timeout,
    )
    state = confirmRecap(state, timeout)

    // The lone Entry was credited, so the Hat is empty and the Round ends into intermission.
    expect(state.scores[teamA]).toBe(1)
    expect(state.hat).toHaveLength(0)
    expect(state.intermissionUntil).not.toBeNull()
  })

  it('round-trips a mid-recap game through storage', () => {
    let state = reachSingleEntryTurn()
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    expect(state.inRecap).toBe(true)
    const restored = fromPersisted(toPersisted(state))
    expect(restored.inRecap).toBe(true)
    expect(restored.turnLog).toHaveLength(1)
    expect(restored.recapReason).toBe('hatEmpty')
    expect(restored.scoresAtTurnStart).not.toBeNull()
  })
})
