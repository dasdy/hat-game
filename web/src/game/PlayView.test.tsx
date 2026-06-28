import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DRAWING_PALETTE } from '../drawing/constants'
import i18n from '../i18n'
import type { GameView } from './connection'
import PlayView from './PlayView'
import { emptyStrokeTrafficSnapshot } from '../drawing/strokeTraffic'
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

const emptyStrokeTraffic = emptyStrokeTrafficSnapshot()

const emptyCanvas = { strokes: [], liveStroke: null, clearNonce: 0 }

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
    turnPenaltyCount: 0,
    roundScores: [{ t1: 0, t2: 0 }],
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
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText('Marie Curie')).toBeInTheDocument()
    expect(screen.getByText(/Mara, you describe/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Got it/ }))
    expect(acts.gotIt).toHaveBeenCalledTimes(1)
    // Teams credits no individual: the click event must not leak through as a guesser ID,
    // or the wire payload would carry a non-string guesserId and the server rejects it.
    expect(acts.gotIt).toHaveBeenCalledWith()
  })

  it('sends penalty for the Teams Describer', () => {
    const acts = actions()
    render(
      <PlayView
        view={playView({ youId: 'p1' })}
        actions={acts}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /Penalty/ }))
    expect(acts.penalty).toHaveBeenCalledTimes(1)
  })

  it('shows the penalty badge after penalties this Turn', () => {
    render(
      <PlayView
        view={playView({ youId: 'p1', turnPenaltyCount: 2 })}
        actions={actions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText(/2 penalties/)).toBeInTheDocument()
  })

  it('shows the hat count and running turn score on the Describer turn', () => {
    render(
      <PlayView
        view={playView({ youId: 'p1', hatSize: 4, turnScore: 2 })}
        actions={actions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText(/4 in hat/)).toBeInTheDocument()
    expect(screen.getByText('+2 this turn')).toBeInTheDocument()
  })

  it('hides Penalty and Got it when the Describer has no in-hand Entry', () => {
    render(
      <PlayView
        view={playView({
          youId: 'p1',
          hatSize: 0,
          turn: {
            phase: 'inProgress',
            teamId: 't1',
            describerId: 'p1',
            deadline: Date.now() + 60000,
          },
        })}
        actions={actions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.queryByRole('button', { name: /Penalty/ }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Got it/ }),
    ).not.toBeInTheDocument()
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
    render(
      <PlayView
        view={view}
        actions={actions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.queryByText('Marie Curie')).not.toBeInTheDocument()
    expect(screen.getByText(/Theo, shout your guesses!/)).toBeInTheDocument()
    expect(
      screen.getByText(/Guessing for Reds · only Mara sees the word/),
    ).toBeInTheDocument()
  })

  it('lets the Describer start an awaiting turn', () => {
    const acts = actions()
    const view = playView({
      youId: 'p1',
      turn: { phase: 'awaitingStart', teamId: 't1', describerId: 'p1' },
    })
    render(
      <PlayView
        view={view}
        actions={acts}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /Start my turn/ }))
    expect(acts.startTurn).toHaveBeenCalledTimes(1)
  })

  it('tells a watcher to wait for the describer to start', () => {
    const view = playView({
      youId: 'p3',
      turn: { phase: 'awaitingStart', teamId: 't1', describerId: 'p1' },
    })
    render(
      <PlayView
        view={view}
        actions={actions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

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
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText(/Who guessed it/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Theo' }))
    expect(acts.gotIt).toHaveBeenCalledWith('p2')
  })

  it('FFA describer sends penalty independently of guesser credit', () => {
    const acts = actions()
    render(
      <PlayView
        view={ffaView({ youId: 'p1' })}
        actions={acts}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /Penalty/ }))
    expect(acts.penalty).toHaveBeenCalledTimes(1)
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
    render(
      <PlayView
        view={view}
        actions={acts}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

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
    render(
      <PlayView
        view={view}
        actions={actions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText(/Iris, shout your guesses!/)).toBeInTheDocument()
    expect(
      screen.getByText(/Mara is describing · shout it out!/),
    ).toBeInTheDocument()
    expect(screen.queryByText('Marie Curie')).not.toBeInTheDocument()
  })

  it('shows watcher copy for a non-active team', () => {
    const view = playView({
      youId: 'p3',
      turn: {
        phase: 'inProgress',
        teamId: 't1',
        describerId: 'p1',
        deadline: Date.now() + 60000,
      },
    })
    render(
      <PlayView
        view={view}
        actions={actions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText(/Iris, shout your guesses!/)).toBeInTheDocument()
    expect(
      screen.getByText(/Iris, watch and wait — Reds is up/),
    ).toBeInTheDocument()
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
    render(
      <PlayView
        view={view}
        actions={actions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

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
    render(
      <PlayView
        view={view}
        actions={actions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText(/Round 1 of 3 complete/)).toBeInTheDocument()
    expect(screen.getByText('Round scoreboard')).toBeInTheDocument()
    expect(
      screen.getByText(/All entries return to the hat/),
    ).toBeInTheDocument()
    expect(screen.queryByText('Marie Curie')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Got it/ }),
    ).not.toBeInTheDocument()
  })

  it('offers Start now during intermission and calls startNextRound', () => {
    const act = actions()
    const view = playView({
      youId: 'p1',
      round: 1,
      turn: null,
      intermissionDeadline: Date.now() + 8000,
      roundScores: [{ t1: 2, t2: 1 }],
      scores: { t1: 2, t2: 1 },
    })
    render(
      <PlayView
        view={view}
        actions={act}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    const button = screen.getByRole('button', { name: /Start now/ })
    fireEvent.click(button)
    expect(act.startNextRound).toHaveBeenCalledOnce()
  })
})

// DrawingSurface observes its container; jsdom has no ResizeObserver, so stand one in. The canvas
// itself stays blank (jsdom reports a 0×0 container, so the surface skips drawing).
class ResizeObserverStub {
  observe(): void {
    // no-op: the test never resizes
  }
  unobserve(): void {
    // no-op
  }
  disconnect(): void {
    // no-op
  }
}

describe('PlayView Round 2 Drawing', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const drawingView = (overrides: Partial<GameView>) =>
    playView({ round: 2, round2Mode: 'drawing', ...overrides })

  it('shows the Describer the drawing canvas, palette, and honor reminder', () => {
    render(
      <PlayView
        view={drawingView({ youId: 'p1' })}
        actions={actions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText(/Mara, you describe/)).toBeInTheDocument()
    expect(screen.getByText('Marie Curie')).toBeInTheDocument()
    expect(screen.getByText(/Draw — no letters or numbers/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pen' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Eraser' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Fill' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /brush/i })).toHaveLength(3)
    expect(screen.getAllByRole('button', { name: /Use the #/ })).toHaveLength(
      DRAWING_PALETTE.length,
    )
    expect(screen.getByRole('button', { name: /Got it/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Penalty/ })).toBeInTheDocument()
  })

  it('hides Drawing describer Penalty and Got it when there is no in-hand Entry', () => {
    render(
      <PlayView
        view={drawingView({
          youId: 'p1',
          hatSize: 0,
          turn: {
            phase: 'inProgress',
            teamId: 't1',
            describerId: 'p1',
            deadline: Date.now() + 60000,
          },
        })}
        actions={actions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: 'Pen' })).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Penalty/ }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Got it/ }),
    ).not.toBeInTheDocument()
  })

  it('sends penalty from the Drawing describer controls', () => {
    const acts = actions()
    render(
      <PlayView
        view={drawingView({ youId: 'p1' })}
        actions={acts}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /Penalty/ }))
    expect(acts.penalty).toHaveBeenCalledTimes(1)
  })

  it('keeps the canvas off until the Describer taps Start', () => {
    render(
      <PlayView
        view={drawingView({
          turn: { phase: 'awaitingStart', teamId: 't1', describerId: 'p1' },
        })}
        actions={actions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.queryAllByRole('button', { name: /pen/i })).toHaveLength(0)
    expect(
      screen.queryByRole('button', { name: 'Undo' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText(/Draw — no letters or numbers/),
    ).not.toBeInTheDocument()
  })

  it('gives watchers a read-only canvas (no palette, no Entry)', () => {
    render(
      <PlayView
        view={drawingView({
          youId: 'p3',
          turn: { phase: 'inProgress', teamId: 't1', describerId: 'p1' },
        })}
        actions={actions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.queryAllByRole('button', { name: /pen/i })).toHaveLength(0)
    expect(
      screen.queryByRole('button', { name: 'Undo' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText(/Draw — no letters or numbers/),
    ).not.toBeInTheDocument()
    expect(screen.queryByText('Marie Curie')).not.toBeInTheDocument()
    expect(screen.getByText(/Iris, shout your guesses!/)).toBeInTheDocument()
    expect(
      screen.getByText(/Iris, watch and wait — Reds is up/),
    ).toBeInTheDocument()
  })

  it('keeps the canvas off for Charades Round 2', () => {
    render(
      <PlayView
        view={playView({ youId: 'p1', round: 2, round2Mode: 'charades' })}
        actions={actions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText(/Act it out — no speaking/)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Pen' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Undo' }),
    ).not.toBeInTheDocument()
  })
})
