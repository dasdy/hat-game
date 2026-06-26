import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import type { GameView } from './connection'
import SubmissionView from './SubmissionView'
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
    startTurn: vi.fn(),
    gotIt: vi.fn(),
    addPlayer: vi.fn(),
    removePlayer: vi.fn(),
    activatePlayer: vi.fn(),
    strokeStart: vi.fn(),
    strokePoint: vi.fn(),
    strokeEnd: vi.fn(),
  }
}

function submissionView(overrides: Partial<GameView> = {}): GameView {
  return {
    joinCode: 'HATX7',
    stage: 'submission',
    hostId: 'p1',
    youId: 'p1',
    seatedPlayerIds: [],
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
    ],
    entriesPerPlayer: 5,
    myEntries: [],
    submissionProgress: null,
    hatSize: 0,
    round: 0,
    scores: {},
    turn: null,
    roundScores: [],
    intermissionDeadline: null,
    turnDurationSec: 60,
    intermissionDurationSec: 8,
    scoreboard: null,
    playFormat: 'teams',
    round2Mode: 'charades',
    ...overrides,
  }
}

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('SubmissionView', () => {
  it('addresses the active player in the header', () => {
    render(
      <SubmissionView
        view={submissionView()}
        actions={actions()}
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.getByRole('heading', { name: 'Mara, toss in your 5 entries' }),
    ).toBeInTheDocument()
  })
})
