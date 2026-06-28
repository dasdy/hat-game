import { describe, expect, it } from 'vitest'
import {
  FOLDED_DELTA_EVENT_TYPES,
  foldDelta,
  foldSnapshot,
  foldWelcome,
} from './foldGameEvent'
import { emptyGameView, type GameView } from './gameView'
import type { ServerEventType } from './protocol'

function baseView(overrides: Partial<GameView> = {}): GameView {
  return {
    ...emptyGameView,
    joinCode: 'HATX7',
    hostId: 'p1',
    youId: 'p1',
    seatedPlayerIds: ['p1'],
    teams: [
      { id: 't1', name: 'Team 1' },
      { id: 't2', name: 'Team 2' },
    ],
    players: [
      {
        id: 'p1',
        nickname: 'Mara',
        teamId: '',
        isHost: true,
        connected: true,
      },
    ],
    ...overrides,
  }
}

describe('foldSnapshot', () => {
  it('replaces baseline fields from a scoped snapshot', () => {
    const view = foldSnapshot(baseView(), {
      id: 'game-1',
      joinCode: 'HATX7',
      stage: 'submission',
      hostId: 'p1',
      teams: [{ id: 't1', name: 'Reds' }],
      players: [
        {
          id: 'p1',
          nickname: 'Mara',
          teamId: 't1',
          isHost: true,
          connected: true,
        },
      ],
      entriesPerPlayer: 5,
      submissionProgress: {
        doneCount: 0,
        totalPlayers: 1,
        players: [{ playerId: 'p1', count: 0, done: false }],
      },
    })
    expect(view.stage).toBe('submission')
    expect(view.entriesPerPlayer).toBe(5)
    expect(view.submissionProgress?.totalPlayers).toBe(1)
  })
})

describe('foldWelcome', () => {
  it('binds the first seat as Active Player', () => {
    const view = foldWelcome(baseView({ youId: null, seatedPlayerIds: [] }), {
      playerId: 'p1',
      rejoinToken: 'tok',
    })
    expect(view.youId).toBe('p1')
    expect(view.seatedPlayerIds).toEqual(['p1'])
  })
})

describe('foldDelta', () => {
  function appliedView(
    view: GameView,
    env: Parameters<typeof foldDelta>[1],
  ): GameView {
    const result = foldDelta(view, env)
    expect(result.kind).toBe('applied')
    if (result.kind !== 'applied') {
      throw new Error('expected applied fold')
    }
    return result.view
  }

  it('folds team and stage deltas', () => {
    let view = baseView()
    view = appliedView(view, {
      seq: 1,
      type: 'playerTeamChanged',
      payload: { playerId: 'p1', teamId: 't1' },
    })
    view = appliedView(view, {
      seq: 2,
      type: 'teamRenamed',
      payload: { teamId: 't1', name: 'Blues' },
    })
    view = appliedView(view, {
      seq: 3,
      type: 'teamAdded',
      payload: { team: { id: 't3', name: 'Team 3' } },
    })
    view = appliedView(view, {
      seq: 4,
      type: 'stageChanged',
      payload: { stage: 'submission', entriesPerPlayer: 5 },
    })

    expect(view.players[0]?.teamId).toBe('t1')
    expect(view.teams.find((team) => team.id === 't1')?.name).toBe('Blues')
    expect(view.teams).toHaveLength(3)
    expect(view.stage).toBe('submission')
    expect(view.entriesPerPlayer).toBe(5)
  })

  it('folds settingsChanged during configuration', () => {
    const view = baseView({ entriesPerPlayer: 5, turnDurationSec: 60 })
    const next = appliedView(view, {
      seq: 1,
      type: 'settingsChanged',
      payload: {
        entriesPerPlayer: 8,
        turnDurationSec: 90,
        playFormat: 'teams',
        round2Mode: 'charades',
      },
    })
    expect(next.entriesPerPlayer).toBe(8)
    expect(next.turnDurationSec).toBe(90)
  })

  it('scopes entrySubmitted to the Active Player', () => {
    const view = baseView({
      stage: 'submission',
      submissionProgress: {
        doneCount: 0,
        totalPlayers: 1,
        players: [{ playerId: 'p1', count: 0, done: false }],
      },
    })
    const next = appliedView(view, {
      seq: 1,
      type: 'entrySubmitted',
      payload: {
        playerId: 'p1',
        count: 1,
        done: false,
        entry: { id: 'e1', text: 'cat' },
      },
    })
    expect(next.myEntries).toEqual([{ id: 'e1', text: 'cat' }])
    expect(next.submissionProgress?.players[0]?.count).toBe(1)
  })

  it('does not expose entry text to non-authors', () => {
    const view = baseView({
      youId: 'p2',
      seatedPlayerIds: ['p1', 'p2'],
      players: [
        ...baseView().players,
        {
          id: 'p2',
          nickname: 'Theo',
          teamId: 't1',
          isHost: false,
          connected: true,
        },
      ],
      submissionProgress: {
        doneCount: 0,
        totalPlayers: 2,
        players: [
          { playerId: 'p1', count: 0, done: false },
          { playerId: 'p2', count: 0, done: false },
        ],
      },
    })
    const next = appliedView(view, {
      seq: 1,
      type: 'entrySubmitted',
      payload: {
        playerId: 'p1',
        count: 1,
        done: false,
        entry: { id: 'e1', text: 'secret' },
      },
    })
    expect(next.myEntries).toEqual([])
    expect(next.submissionProgress?.players[0]?.count).toBe(1)
  })
})

describe('fold coverage drift guard', () => {
  const ALL_SERVER_EVENTS: ServerEventType[] = [
    'snapshot',
    'welcome',
    'error',
    'playerJoined',
    'playerRemoved',
    'playerDisconnected',
    'hostChanged',
    'gameEnded',
    'teamAdded',
    'teamRemoved',
    'teamRenamed',
    'playerTeamChanged',
    'settingsChanged',
    'stageChanged',
    'entrySubmitted',
    'turnStarted',
    'entryGuessed',
    'entryPenalized',
    'turnEnded',
    'roundEnded',
    'roundStarted',
    'seatsReclaimed',
    'strokeStarted',
    'strokePoints',
    'strokeEnded',
    'strokeFilled',
    'strokeUndone',
    'strokeCleared',
  ]

  const DOCUMENTED_OUT_OF_BAND = new Set([
    'snapshot',
    'welcome',
    'error',
    'gameEnded',
    'seatsReclaimed',
    'strokeStarted',
    'strokePoints',
    'strokeEnded',
    'strokeFilled',
    'strokeUndone',
    'strokeCleared',
  ])

  it('every sequenced delta event type has fold coverage', () => {
    for (const eventType of ALL_SERVER_EVENTS) {
      if (DOCUMENTED_OUT_OF_BAND.has(eventType)) {
        continue
      }
      expect(FOLDED_DELTA_EVENT_TYPES).toContain(eventType)
    }
  })
})
