import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import type { GameView } from './connection'
import TurnRecapView from './TurnRecapView'
import type { GameActions } from './useGame'

function actions(): GameActions {
  return {
    pickTeam: vi.fn(),
    assignTeam: vi.fn(),
    renameTeam: vi.fn(),
    addTeam: vi.fn(),
    removeTeam: vi.fn(),
    updateSettings: vi.fn(),
    setPlayFormat: vi.fn(),
    lockRoster: vi.fn(),
    submitEntry: vi.fn(),
    startPlay: vi.fn(),
    startNextRound: vi.fn(),
    startTurn: vi.fn(),
    gotIt: vi.fn(),
    penalty: vi.fn(),
    confirmTurnRecap: vi.fn(),
    reviseTurnOutcome: vi.fn(),
    addPlayer: vi.fn(),
    removePlayer: vi.fn(),
    activatePlayer: vi.fn(),
    strokeStart: vi.fn(),
    strokePoints: vi.fn(),
    strokeEnd: vi.fn(),
    strokeFill: vi.fn(),
    strokeUndo: vi.fn(),
    strokeClear: vi.fn(),
    recordStrokeBaselineSample: vi.fn(),
  }
}

function recapView(overrides: Partial<GameView>): GameView {
  return {
    joinCode: 'HATX7',
    stage: 'play',
    hostId: 'p1',
    youId: 'p1',
    seatedPlayerIds: ['p1'],
    teams: [
      { id: 't1', name: 'Reds' },
      { id: 't2', name: 'Blues' },
    ],
    players: [
      {
        id: 'p1',
        nickname: 'Mara',
        teamId: 't1',
        isHost: true,
        connected: true,
      },
      {
        id: 'p2',
        nickname: 'Theo',
        teamId: 't2',
        isHost: false,
        connected: true,
      },
    ],
    entriesPerPlayer: 0,
    myEntries: [],
    submissionProgress: null,
    hatSize: 1,
    round: 1,
    scores: { t1: 3, t2: 1 },
    turn: {
      phase: 'recap',
      teamId: 't1',
      describerId: 'p1',
      recapDeadline: Date.now() + 60_000,
    },
    turnPenaltyCount: 0,
    roundScores: [{ t1: 3, t2: 1 }],
    intermissionDeadline: null,
    turnDurationSec: 60,
    intermissionDurationSec: 8,
    scoreboard: null,
    playFormat: 'teams',
    round2Mode: 'charades',
    turnRecap: {
      turnScore: 2,
      wordsReturning: 0,
      log: [
        { entryId: 'e1', text: 'Marie Curie', outcome: 'got' },
        { entryId: 'e2', text: 'Rubber duck', outcome: 'got' },
      ],
    },
    recapDeadline: Date.now() + 60_000,
    ...overrides,
  }
}

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('TurnRecapView', () => {
  it('shows Describer word list and confirm button', () => {
    render(
      <TurnRecapView
        view={recapView({})}
        actions={actions()}
        isDescriber
        onLeave={vi.fn()}
      />,
    )
    expect(screen.getByText('Marie Curie')).toBeInTheDocument()
    expect(screen.getByText(/Next:.*turn/i)).toBeInTheDocument()
  })

  it('shows secret message on Everyone tab for non-Describers', () => {
    render(
      <TurnRecapView
        view={recapView({
          youId: 'p2',
          turnRecap: { turnScore: 2, wordsReturning: 0 },
        })}
        actions={actions()}
        isDescriber={false}
        onLeave={vi.fn()}
      />,
    )
    expect(screen.getByText(/words stay secret/i)).toBeInTheDocument()
    expect(screen.queryByText('Marie Curie')).not.toBeInTheDocument()
  })

  it('calls reviseTurnOutcome when toggling penalty', () => {
    const act = actions()
    render(
      <TurnRecapView
        view={recapView({})}
        actions={act}
        isDescriber
        onLeave={vi.fn()}
      />,
    )
    fireEvent.click(screen.getAllByText(/Penalty/i)[0])
    expect(act.reviseTurnOutcome).toHaveBeenCalledWith([
      { entryId: 'e1', outcome: 'penalty', guesserId: undefined },
    ])
  })
})
