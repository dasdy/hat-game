import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
    turnPenaltyCount: 0,
    roundScores: [],
    intermissionDeadline: null,
    turnDurationSec: 60,
    intermissionDurationSec: 8,
    scoreboard: null,
    playFormat: 'teams',
    round2Mode: 'charades',
    turnRecap: null,
    recapDeadline: null,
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

  it('submits a trimmed entry via the Save button and clears the draft', () => {
    const acts = actions()
    render(
      <SubmissionView
        view={submissionView()}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    const input = screen.getByPlaceholderText(/Entry 1/)
    fireEvent.change(input, { target: { value: '  cat  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(acts.submitEntry).toHaveBeenCalledWith('cat')
    expect(input).toHaveValue('')
  })

  it('submits an entry on Enter', () => {
    const acts = actions()
    render(
      <SubmissionView
        view={submissionView()}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    const input = screen.getByPlaceholderText(/Entry 1/)
    fireEvent.change(input, { target: { value: 'dog' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(acts.submitEntry).toHaveBeenCalledWith('dog')
  })

  it('ignores a blank draft and disables Save', () => {
    const acts = actions()
    render(
      <SubmissionView
        view={submissionView()}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    const input = screen.getByPlaceholderText(/Entry 1/)
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(acts.submitEntry).not.toHaveBeenCalled()
  })

  it('hides the input and shows the done note once the limit is reached', () => {
    render(
      <SubmissionView
        view={submissionView({
          entriesPerPlayer: 2,
          myEntries: [
            { id: 'e1', text: 'cat' },
            { id: 'e2', text: 'dog' },
          ],
        })}
        actions={actions()}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.queryByPlaceholderText(/Entry/)).not.toBeInTheDocument()
    expect(screen.getByText(/All your entries are in/)).toBeInTheDocument()
  })

  it('shows roster progress and who the hat is waiting on', () => {
    render(
      <SubmissionView
        view={submissionView({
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
          submissionProgress: {
            doneCount: 1,
            totalPlayers: 2,
            players: [
              { playerId: 'p1', count: 5, done: true },
              { playerId: 'p2', count: 0, done: false },
            ],
          },
        })}
        actions={actions()}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText('1/2')).toBeInTheDocument()
    expect(screen.getByText('Waiting on Theo…')).toBeInTheDocument()
  })

  it('renders the host start-play control when every player has submitted', () => {
    const acts = actions()
    render(
      <SubmissionView
        view={submissionView({
          submissionProgress: {
            doneCount: 1,
            totalPlayers: 1,
            players: [{ playerId: 'p1', count: 5, done: true }],
          },
        })}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Seal hat & start ▶' }))
    expect(acts.startPlay).toHaveBeenCalledTimes(1)
    expect(
      screen.queryByRole('button', { name: 'Start anyway ▶' }),
    ).not.toBeInTheDocument()
  })

  it('shows start-anyway instead of seal when remote players are still submitting', () => {
    const acts = actions()
    render(
      <SubmissionView
        view={submissionView({
          youId: 'p2',
          seatedPlayerIds: ['p1', 'p2'],
          myEntries: [
            { id: 'e1', text: 'a' },
            { id: 'e2', text: 'b' },
            { id: 'e3', text: 'c' },
            { id: 'e4', text: 'd' },
            { id: 'e5', text: 'e' },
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
              teamId: 't1',
              isHost: false,
              connected: true,
            },
            {
              id: 'p3',
              nickname: 'Iris',
              teamId: 't2',
              isHost: false,
              connected: true,
            },
          ],
          submissionProgress: {
            doneCount: 2,
            totalPlayers: 3,
            players: [
              { playerId: 'p1', count: 5, done: true },
              { playerId: 'p2', count: 5, done: true },
              { playerId: 'p3', count: 0, done: false },
            ],
          },
        })}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.queryByRole('button', { name: 'Seal hat & start ▶' }),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Waiting on Iris…')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Start anyway ▶' }))
    expect(acts.startPlay).toHaveBeenCalledTimes(1)
  })

  it('hides the start-play control when this seat is not the host', () => {
    render(
      <SubmissionView
        view={submissionView({ youId: 'p2', hostId: 'p1' })}
        actions={actions()}
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.queryByRole('button', { name: 'Seal hat & start ▶' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Start anyway ▶' }),
    ).not.toBeInTheDocument()
  })

  it('shows roster-wide progress including remote players', () => {
    render(
      <SubmissionView
        view={submissionView({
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
              teamId: 't1',
              isHost: false,
              connected: true,
            },
            {
              id: 'p3',
              nickname: 'Iris',
              teamId: 't2',
              isHost: false,
              connected: true,
            },
          ],
          submissionProgress: {
            doneCount: 2,
            totalPlayers: 2,
            players: [
              { playerId: 'p1', count: 5, done: true },
              { playerId: 'p2', count: 5, done: true },
            ],
          },
        })}
        actions={actions()}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText('2/3')).toBeInTheDocument()
    expect(screen.getByText('Waiting on Iris…')).toBeInTheDocument()
  })

  it('gates a shared device behind a handoff once the active seat is done', () => {
    const acts = actions()
    render(
      <SubmissionView
        view={submissionView({
          youId: 'p1',
          seatedPlayerIds: ['p1', 'p2'],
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
          submissionProgress: {
            doneCount: 1,
            totalPlayers: 2,
            players: [
              { playerId: 'p1', count: 5, done: true },
              { playerId: 'p2', count: 0, done: false },
            ],
          },
        })}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.getByRole('heading', { name: "Theo — you're up" }),
    ).toBeInTheDocument()
    fireEvent.click(
      screen.getByRole('button', { name: "I'm Theo — continue ▶" }),
    )
    expect(acts.activatePlayer).toHaveBeenCalledWith('p2')
  })
})
