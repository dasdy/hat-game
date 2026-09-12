import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fromPersisted,
  persistState,
  restoreState,
  toPersisted,
  toSnapshot,
} from './localEngine'
import { readLocalGame } from './localGameStorage'
import {
  fakeLocalStorage,
  apply,
  expectReject,
  setupFourPlayers,
} from './localEngine.test-helpers'

beforeEach(() => {
  vi.stubGlobal('localStorage', fakeLocalStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('localEngine submission', () => {
  it('scopes entry text to the active player after activation', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    const guest = state.players.find((player) => player.id !== state.hostId)
    if (!guest) {
      throw new Error('expected guest player')
    }
    state = apply(state, {
      type: 'activatePlayer',
      payload: { playerId: guest.id },
    })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'secret word' },
    })
    expect(state.submissions[guest.id]).toHaveLength(1)
    expect(state.submissions[state.hostId]).toHaveLength(0)
  })

  it('partial seal collects submitted entries into the hat', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'one' },
    })
    state = apply(state, { type: 'startPlay' })
    expect(state.stage).toBe('play')
    expect(state.hat).toHaveLength(1)
    expect(state.hat[0]?.text).toBe('one')
  })

  it('startPlay succeeds when the active player is not the host', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    const guest = state.players.find((player) => player.id !== state.hostId)
    if (!guest) {
      throw new Error('expected guest player')
    }
    state = apply(state, {
      type: 'activatePlayer',
      payload: { playerId: guest.id },
    })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'secret' },
    })
    expect(state.activePlayerId).not.toBe(state.hostId)
    state = apply(state, { type: 'startPlay' })
    expect(state.stage).toBe('play')
    expect(state.hat).toHaveLength(1)
  })

  it('editEntry updates the text in place and keeps the id', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'Marie Curei' },
    })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'Rubber duck' },
    })
    const first = state.submissions[state.hostId][0]
    state = apply(state, {
      type: 'editEntry',
      payload: { id: first.id, text: 'Marie Curie' },
    })
    expect(state.submissions[state.hostId]).toHaveLength(2)
    expect(state.submissions[state.hostId][0]).toEqual({
      id: first.id,
      text: 'Marie Curie',
    })
    expect(state.submissions[state.hostId][1].text).toBe('Rubber duck')
  })

  it('removeEntry deletes the entry and reopens all-submitted', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    for (let i = 0; i < state.entriesPerPlayer; i++) {
      state = apply(state, {
        type: 'submitEntry',
        payload: { text: `entry ${String(i)}` },
      })
    }
    const doneRow = toSnapshot(
      state,
      state.activePlayerId,
    ).submissionProgress?.players.find(
      (player) => player.playerId === state.hostId,
    )
    expect(doneRow?.done).toBe(true)

    const target = state.submissions[state.hostId][0]
    state = apply(state, {
      type: 'removeEntry',
      payload: { id: target.id },
    })
    expect(state.submissions[state.hostId]).toHaveLength(
      state.entriesPerPlayer - 1,
    )
    expect(
      state.submissions[state.hostId].some((entry) => entry.id === target.id),
    ).toBe(false)
    const reopened = toSnapshot(
      state,
      state.activePlayerId,
    ).submissionProgress?.players.find(
      (player) => player.playerId === state.hostId,
    )
    expect(reopened?.done).toBe(false)
  })

  it('scopes edits to the active player and rejects unknown ids', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'host word' },
    })
    const hostEntry = state.submissions[state.hostId][0]
    const guest = state.players.find((player) => player.id !== state.hostId)
    if (!guest) {
      throw new Error('expected guest player')
    }
    state = apply(state, {
      type: 'activatePlayer',
      payload: { playerId: guest.id },
    })
    // The guest seat cannot address the host's Entry.
    expectReject(
      state,
      { type: 'editEntry', payload: { id: hostEntry.id, text: 'nope' } },
      'ENTRY_NOT_FOUND',
    )
    expectReject(
      state,
      { type: 'removeEntry', payload: { id: hostEntry.id } },
      'ENTRY_NOT_FOUND',
    )
  })

  it('rejects edit/remove after the hat is sealed', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'before seal' },
    })
    const entry = state.submissions[state.hostId][0]
    state = apply(state, { type: 'startPlay' })
    expectReject(
      state,
      { type: 'editEntry', payload: { id: entry.id, text: 'too late' } },
      'WRONG_STAGE',
    )
    expectReject(
      state,
      { type: 'removeEntry', payload: { id: entry.id } },
      'WRONG_STAGE',
    )
  })

  it('rejects editing to blank text', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'keep me' },
    })
    const entry = state.submissions[state.hostId][0]
    expectReject(
      state,
      { type: 'editEntry', payload: { id: entry.id, text: '   ' } },
      'ENTRY_INVALID',
    )
  })
})

describe('localEngine persistence', () => {
  it('round-trips mid-submission through storage', () => {
    let state = setupFourPlayers()
    state = apply(state, { type: 'lockRoster' })
    state = apply(state, {
      type: 'submitEntry',
      payload: { text: 'saved' },
    })
    persistState(state)
    const raw = readLocalGame()
    expect(raw?.stage).toBe('submission')
    expect(raw?.submissions[state.hostId]).toHaveLength(1)
    const restored = restoreState()
    expect(restored?.stage).toBe('submission')
    expect(restored?.submissions[state.hostId]).toHaveLength(1)
    expect(fromPersisted(toPersisted(state)).submissions).toEqual(
      state.submissions,
    )
  })
})
