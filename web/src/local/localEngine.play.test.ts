import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  advanceIntermissions,
  dispatch,
  expireTurns,
  fromPersisted,
  handoffSafe,
  persistState,
  restoreState,
  toPersisted,
  toSnapshot,
  type LocalEngineState,
} from './localEngine'
import { clearLocalGame, readLocalGame } from './localGameStorage'
import { readResumableLocalGame } from './readResumableLocalGame'
import {
  fakeLocalStorage,
  apply,
  confirmRecap,
  setupFourPlayers,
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

describe('localEngine play', () => {
  it('rotates describers across teams in round-robin order', () => {
    let state = reachPlay()
    const [p0, p1, p2] = state.players
    const teamA = state.teams[0].id
    const teamB = state.teams[1].id

    expect(state.describerId).toBe(p0.id)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamA)

    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: p0.id } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    let deadline = BASE_NOW + state.turnDurationsSec[0] * 1000 + 1000
    state = expireTurns(state, deadline).state
    state = confirmRecap(state, deadline)

    expect(state.describerId).toBe(p2.id)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamB)

    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: p2.id } },
      deadline,
    )
    state = apply(state, { type: 'startTurn' }, deadline)
    deadline += state.turnDurationsSec[0] * 1000 + 1000
    state = expireTurns(state, deadline).state
    state = confirmRecap(state, deadline)

    expect(state.describerId).toBe(p1.id)
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamA)
    expect(state.teamTurns[teamA]).toBe(1)
  })

  it('returns the in-hand entry to the hat on recap confirm, not at timeout (issue 68)', () => {
    let state = reachPlay()
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    expect(state.hat).toHaveLength(1)
    expect(state.currentEntry).not.toBeNull()

    // At timeout the in-hand Entry is logged as missed and held out of the Hat until confirm — the
    // Describer may still reclassify it — so the Hat keeps only the one undrawn Entry.
    state = expireTurns(
      state,
      BASE_NOW + state.turnDurationsSec[0] * 1000 + 1000,
    ).state
    expect(state.turnActive).toBe(false)
    expect(state.hat).toHaveLength(1)
    expect(state.turnLog).toHaveLength(1)
    expect(state.turnLog[0].outcome).toBe('missed')

    // Left as missed, it returns to the Hat on confirm (no steal).
    state = confirmRecap(state)
    expect(state.hat).toHaveLength(2)
  })

  it('scopes entry text to the active describer in snapshots', () => {
    let state = reachPlay()
    const describer = state.describerId
    const guesser = state.players.find((player) => player.id !== describer)
    if (!guesser) {
      throw new Error('expected guesser')
    }
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)

    const describerView = toSnapshot(state, describer)
    const guesserView = toSnapshot(state, guesser.id)
    expect(describerView.turn?.entry?.text).toBeTruthy()
    expect(guesserView.turn?.entry).toBeUndefined()
  })

  it('carries leftover time to the same unit when the hat empties mid-turn', () => {
    let state = reachPlay()
    const teamA = state.teams[0].id
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 2000)
    // Emptying the Hat mid-Turn on a non-final Round carries the leftover time over to the same
    // unit (issue 75, ADR 0016): confirm advances the Round with no intermission and no rotation.
    state = confirmRecap(state, BASE_NOW + 2000)
    expect(state.intermissionUntil).toBeNull()
    expect(state.round).toBe(2)
    expect(state.scores[teamA]).toBe(2)
    // Same unit and Describer keep the Turn (awaitingStart) with the Hat refilled and time carried.
    expect(state.teamOrder[state.activeTeamIdx]).toBe(teamA)
    expect(state.describerId).toBe(describer)
    expect(state.turnActive).toBe(false)
    expect(state.hat).toHaveLength(2)
    // 60s Turn, emptied 2s in -> ~58s carried, never reset to a full clock.
    expect(state.carryRemainingMs).toBe(state.turnDurationsSec[0] * 1000 - 2000)
  })

  it('skips intermission when startNextRound is sent early', () => {
    let state = reachPlay()
    const teamB = state.teams[1].id
    state = reachRoundIntermission(state)
    expect(state.intermissionUntil).not.toBeNull()

    const skipped = apply(state, { type: 'startNextRound' }, BASE_NOW + 2500)
    expect(skipped.intermissionUntil).toBeNull()
    expect(skipped.round).toBe(2)
    expect(skipped.teamOrder[skipped.activeTeamIdx]).toBe(teamB)

    const again = dispatch(skipped, { type: 'startNextRound' }, BASE_NOW + 2600)
    expect(again.ok).toBe(false)
    if (!again.ok) {
      expect(again.code).toBe('NOT_IN_INTERMISSION')
    }
  })

  it('rejects activatePlayer mid-turn', () => {
    let state = reachPlay()
    const describer = state.describerId
    const other = state.players.find((player) => player.id !== describer)
    if (!other) {
      throw new Error('expected other player')
    }
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    expect(handoffSafe(state)).toBe(false)
    const result = dispatch(
      state,
      { type: 'activatePlayer', payload: { playerId: other.id } },
      BASE_NOW,
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe('NOT_HANDOFF_SAFE')
    }
  })

  it('finishes after three rounds and excludes finished games from resume', () => {
    let state = reachPlay()
    const teamA = state.teams[0].id
    const teamB = state.teams[1].id
    let now = BASE_NOW

    // Rounds end via the timeout path so the rotation advances to the next unit each Round (a
    // mid-Turn Hat exhaustion would carry over to the same unit instead — issue 75, ADR 0016).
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
    expect(state.scores[teamA]).toBe(4)
    expect(state.scores[teamB]).toBe(2)
    persistState(state)
    expect(readResumableLocalGame()).toBeNull()
    clearLocalGame()
    expect(readLocalGame()).toBeNull()
  })

  it('round-trips mid-play through storage', () => {
    let state = reachPlay()
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    persistState(state)
    const restored = restoreState()
    expect(restored?.stage).toBe('play')
    expect(restored?.turnActive).toBe(true)
    expect(restored?.hat).toHaveLength(1)
    expect(restored?.scores[state.teams[0].id]).toBe(0)
    expect(restored?.currentEntry?.text).toBeTruthy()
    expect(restored?.describerId).toBe(describer)
  })

  it('reveals the guessed-this-Turn list to everyone but never the in-hand Entry (issue 73)', () => {
    let state = reachPlay(['one', 'two', 'three'], 'hard')
    const describer = state.describerId
    const other =
      state.players.map((p) => p.id).find((id) => id !== describer) ?? ''
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    // Before any Got it the guessed list is empty for every seat.
    expect(toSnapshot(state, describer).turnGuessed ?? []).toEqual([])
    expect(toSnapshot(state, other).turnGuessed ?? []).toEqual([])

    // Capture the in-hand Entry via the Describer's own (private) snapshot, then guess it.
    const inHand = toSnapshot(state, describer).turn?.entry?.text ?? ''
    expect(inHand).not.toBe('')
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)

    // The guessed Entry's text is now public — revealed to the Describer and to other seats alike.
    expect(toSnapshot(state, describer).turnGuessed).toEqual([inHand])
    const guesserView = toSnapshot(state, other)
    expect(guesserView.turnGuessed).toEqual([inHand])
    // ...but a non-Describer still never sees the NEW in-hand Entry (ADR 0002).
    expect(guesserView.turn?.entry).toBeUndefined()

    // A discard/Penalty is not a guess: it must not extend the list.
    state = apply(state, { type: 'penalty' }, BASE_NOW + 2000)
    expect(toSnapshot(state, describer).turnGuessed).toEqual([inHand])
  })

  it('keeps Teams got it scoring at +1 to the active team', () => {
    let state = reachPlay()
    const teamA = state.teams[0].id
    const describer = state.describerId
    state = apply(
      state,
      { type: 'activatePlayer', payload: { playerId: describer } },
      BASE_NOW,
    )
    state = apply(state, { type: 'startTurn' }, BASE_NOW)
    state = apply(state, { type: 'gotIt' }, BASE_NOW + 1000)
    expect(state.scores[teamA]).toBe(1)
    expect(state.turnScore).toBe(1)
  })
})

describe('rotation shuffle at Play start (issue 71)', () => {
  // A known permutation so the frozen order is assertable; the engine core defaults to identity.
  const reverseShuffle = <T>(items: T[]): T[] => [...items].reverse()

  function startPlayReversed(state: LocalEngineState): LocalEngineState {
    const result = dispatch(
      state,
      { type: 'startPlay' },
      BASE_NOW,
      reverseShuffle,
    )
    if (!result.ok) {
      throw new Error(result.code)
    }
    return result.state
  }

  function reachTeamsReversed(): LocalEngineState {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    for (const text of ['a', 'b']) {
      state = apply(state, { type: 'submitEntry', payload: { text } })
    }
    return startPlayReversed(state)
  }
  it("shuffles Team order and each Team's Describer order", () => {
    const state = reachTeamsReversed()
    const [host, b, c, d] = state.players
    const team0 = state.teams[0].id
    const team1 = state.teams[1].id

    // Natural order [team0, team1] with members [host,b] and [c,d] reverses to:
    expect(state.teamOrder).toEqual([team1, team0])
    expect(state.memberOrder[team0]).toEqual([b.id, host.id])
    expect(state.memberOrder[team1]).toEqual([d.id, c.id])
    // Order is a permutation of all units/members.
    expect([...state.teamOrder].sort()).toEqual([team0, team1].sort())
    // Opening Turn: first unit is team1, first Describer is that Team's first member.
    expect(state.teamOrder[state.activeTeamIdx]).toBe(team1)
    expect(state.describerId).toBe(d.id)
  })

  it('freezes the shuffled order stably across all three Rounds', () => {
    let state = reachTeamsReversed()
    const [host, b, c, d] = state.players
    const team0 = state.teams[0].id
    const team1 = state.teams[1].id
    const frozenTeamOrder = [...state.teamOrder]
    const frozenMember0 = [...state.memberOrder[team0]]
    const frozenMember1 = [...state.memberOrder[team1]]

    // Each Round is one Describer's Turn (drains the 2-Entry Hat); pointers carry forward through
    // the frozen order: team1(d) -> team0(b) -> team1(c).
    const expectedDescribers = [d.id, b.id, c.id]
    let now = BASE_NOW
    for (let round = 1; round <= 3; round++) {
      expect(state.teamOrder).toEqual(frozenTeamOrder)
      expect(state.memberOrder[team0]).toEqual(frozenMember0)
      expect(state.memberOrder[team1]).toEqual(frozenMember1)
      expect(state.describerId).toBe(expectedDescribers[round - 1])

      // Timeout-path Round end so the rotation advances to the next unit each Round (a mid-Turn
      // Hat exhaustion would carry over to the same unit — issue 75, ADR 0016).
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
    // team1 described in Rounds 1 and 3 (+2 each), team0 in Round 2 (+2).
    expect(state.scores[team1]).toBe(4)
    expect(state.scores[team0]).toBe(2)
    // host is unused in the intentionally-reduced play-through above.
    expect(host.id).toBeTruthy()
  })

  it('resolves a Describer after reloading a Teams game persisted before memberOrder', () => {
    // A Teams game persisted mid-Play before the issue-71 shuffle landed has teamOrder but no
    // memberOrder; on reload it restores as {}. Without a roster fallback in readyNextDescriber
    // the next Turn resolves no Describer and the game hangs on a held Turn.
    let state = reachPlay()
    const [, , c] = state.players
    const legacy = toPersisted(state)
    delete legacy.memberOrder
    state = fromPersisted(legacy)
    expect(state.memberOrder).toEqual({})

    // End Round 1 via the timeout path and auto-advance into Round 2, where the next unit's
    // Describer must resolve from roster order despite the missing memberOrder (a mid-Turn Hat
    // exhaustion would carry over to the same unit — issue 75, ADR 0016).
    state = reachRoundIntermission(state, '', BASE_NOW)
    state = advanceIntermissions(
      state,
      (state.intermissionUntil ?? 0) + 1000,
    ).state

    expect(state.stage).toBe('play')
    expect(state.round).toBe(2)
    // Round 2 resumes on the next unit (team1); its Describer resolves via the roster fallback.
    expect(state.describerId).toBe(c.id)
  })
})
