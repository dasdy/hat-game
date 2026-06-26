import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import type { GameView } from './connection'
import PlayView from './PlayView'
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
  }
}

// A two-team game mid-play: p1 (Team 1) is the Describer, p2 (Team 1) guesses, p3 (Team 2) watches.
function playView(overrides: Partial<GameView>): GameView {
  return {
    joinCode: 'HATX7',
    stage: 'play',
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
    entriesPerPlayer: 0,
    myEntries: [],
    submissionProgress: null,
    hatSize: 3,
    round: 1,
    scores: { t1: 0, t2: 0 },
    turn: {
      phase: 'inProgress',
      teamId: 't1',
      describerId: 'p1',
      deadline: Date.now() + 60000,
      entry: { id: 'e1', text: 'Marie Curie' },
    },
    roundScores: [{ t1: 0, t2: 0 }],
    intermissionDeadline: null,
    turnDurationSec: 60,
    intermissionDurationSec: 8,
    scoreboard: null,
    playFormat: 'teams',
    ...overrides,
  }
}

// A Free-for-all game mid-play: p1 describes, p2/p3 are guessers, scores keyed by Player ID.
function ffaView(overrides: Partial<GameView>): GameView {
  return playView({
    playFormat: 'freeForAll',
    players: [
      { id: 'p1', nickname: 'Mara', teamId: '', isHost: true, connected: true },
      {
        id: 'p2',
        nickname: 'Theo',
        teamId: '',
        isHost: false,
        connected: true,
      },
      {
        id: 'p3',
        nickname: 'Iris',
        teamId: '',
        isHost: false,
        connected: true,
      },
    ],
    scores: { p1: 0, p2: 0, p3: 0 },
    roundScores: [{ p1: 0, p2: 0, p3: 0 }],
    turn: {
      phase: 'inProgress',
      teamId: 'p1',
      describerId: 'p1',
      deadline: Date.now() + 60000,
      entry: { id: 'e1', text: 'Marie Curie' },
    },
    ...overrides,
  })
}

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('PlayView', () => {
  it('shows the Entry and scores it for the Describer', () => {
    const acts = actions()
    render(
      <PlayView
        view={playView({ youId: 'p1' })}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText('Marie Curie')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Got it/ }))
    expect(acts.gotIt).toHaveBeenCalledTimes(1)
    // Teams credits no individual: the click event must not leak through as a guesser ID,
    // or the wire payload would carry a non-string guesserId and the server rejects it.
    expect(acts.gotIt).toHaveBeenCalledWith()
  })

  it('never shows the Entry to a guesser', () => {
    // The same Turn, but seen from p2 (a guesser on the active Team). The scoped server view
    // would carry no entry; even given one defensively, the guesser branch must not render it.
    const view = playView({
      youId: 'p2',
      turn: {
        phase: 'inProgress',
        teamId: 't1',
        describerId: 'p1',
        deadline: Date.now() + 60000,
      },
    })
    render(<PlayView view={view} actions={actions()} onLeave={vi.fn()} />)

    expect(screen.queryByText('Marie Curie')).not.toBeInTheDocument()
    expect(screen.getByText(/Mara is describing/)).toBeInTheDocument()
    expect(screen.getByText(/Guess for Reds/)).toBeInTheDocument()
  })

  it('lets the Describer start an awaiting turn', () => {
    const acts = actions()
    const view = playView({
      youId: 'p1',
      turn: { phase: 'awaitingStart', teamId: 't1', describerId: 'p1' },
    })
    render(<PlayView view={view} actions={acts} onLeave={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: /Start my turn/ }))
    expect(acts.startTurn).toHaveBeenCalledTimes(1)
  })

  it('tells a watcher to wait for the describer to start', () => {
    const view = playView({
      youId: 'p3',
      turn: { phase: 'awaitingStart', teamId: 't1', describerId: 'p1' },
    })
    render(<PlayView view={view} actions={actions()} onLeave={vi.fn()} />)

    expect(screen.getByText(/Waiting for Mara/)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Start my turn/ }),
    ).not.toBeInTheDocument()
  })

  it('FFA describer credits the chosen guesser on Got it', () => {
    const acts = actions()
    render(
      <PlayView
        view={ffaView({ youId: 'p1' })}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText(/Who guessed it/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Theo' }))
    expect(acts.gotIt).toHaveBeenCalledWith('p2')
  })

  it('FFA defaults attribution with a single eligible guesser', () => {
    const acts = actions()
    const view = ffaView({
      youId: 'p1',
      players: [
        {
          id: 'p1',
          nickname: 'Mara',
          teamId: '',
          isHost: true,
          connected: true,
        },
        {
          id: 'p2',
          nickname: 'Theo',
          teamId: '',
          isHost: false,
          connected: true,
        },
      ],
      scores: { p1: 0, p2: 0 },
    })
    render(<PlayView view={view} actions={acts} onLeave={vi.fn()} />)

    expect(screen.queryByText(/Who guessed it/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Got it/ }))
    expect(acts.gotIt).toHaveBeenCalledWith('p2')
  })

  it('FFA casts every non-describer as a guesser (no watcher role)', () => {
    const view = ffaView({
      youId: 'p3',
      turn: {
        phase: 'inProgress',
        teamId: 'p1',
        describerId: 'p1',
        deadline: Date.now() + 60000,
      },
    })
    render(<PlayView view={view} actions={actions()} onLeave={vi.fn()} />)

    expect(screen.getByText(/Mara is describing/)).toBeInTheDocument()
    expect(screen.getByText(/Guess it/)).toBeInTheDocument()
    expect(screen.queryByText('Marie Curie')).not.toBeInTheDocument()
  })

  it('FFA scoreboard lists players, not teams', () => {
    const view = ffaView({
      youId: 'p3',
      scores: { p1: 4, p2: 2, p3: 0 },
      turn: {
        phase: 'inProgress',
        teamId: 'p1',
        describerId: 'p1',
        deadline: Date.now() + 60000,
      },
    })
    render(<PlayView view={view} actions={actions()} onLeave={vi.fn()} />)

    expect(screen.getByText('Mara')).toBeInTheDocument()
    expect(screen.getByText('Iris')).toBeInTheDocument()
    expect(screen.queryByText('Reds')).not.toBeInTheDocument()
  })

  it('shows the scoreboard intermission between rounds, never the Entry', () => {
    // Round 1 ended: an intermission with no active Turn. The view shows the round subtotals and
    // running totals while it counts down to the auto-advance — and must not leak any Entry.
    const view = playView({
      youId: 'p1',
      round: 1,
      turn: null,
      intermissionDeadline: Date.now() + 8000,
      roundScores: [{ t1: 2, t2: 1 }],
      scores: { t1: 2, t2: 1 },
    })
    render(<PlayView view={view} actions={actions()} onLeave={vi.fn()} />)

    expect(screen.getByText(/Round 1 done/)).toBeInTheDocument()
    expect(screen.getByText(/next round starting/)).toBeInTheDocument()
    expect(screen.queryByText('Marie Curie')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Got it/ }),
    ).not.toBeInTheDocument()
  })
})
