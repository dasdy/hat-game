import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DRAWING_PALETTE } from '../drawing/constants'
import i18n from '../i18n'
import type { GameView } from './gameView'
import PlayView from './PlayView'
import { emptyStrokeTrafficSnapshot } from '../drawing/strokeTraffic'
import {
  ffaInProgressView,
  mockGameActions,
  playInProgressView,
} from './testFixtures'

const emptyStrokeTraffic = emptyStrokeTrafficSnapshot()

const emptyCanvas = { strokes: [], liveStroke: null, clearNonce: 0 }

// These suites assert the Hard-mode "Penalty −1" copy and badge; Easy discard copy is covered by
// its own case below. Default to Hard here so existing assertions hold; individual cases override.
function playView(overrides: Partial<GameView>): GameView {
  return playInProgressView({ penaltyMode: 'hard', ...overrides })
}

function ffaView(overrides: Partial<GameView>): GameView {
  return ffaInProgressView({ penaltyMode: 'hard', ...overrides })
}

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('PlayView', () => {
  it('shows the Entry and scores it for the Describer', () => {
    const acts = mockGameActions()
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
    const acts = mockGameActions()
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

  it('shows a Discard button (not Penalty) in Easy mode and sends penalty', () => {
    const acts = mockGameActions()
    render(
      <PlayView
        view={playView({ youId: 'p1', penaltyMode: 'easy' })}
        actions={acts}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.queryByRole('button', { name: /Penalty/ }),
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Discard/ }))
    expect(acts.penalty).toHaveBeenCalledTimes(1)
  })

  it('shows the penalty badge after penalties this Turn', () => {
    render(
      <PlayView
        view={playView({ youId: 'p1', turnPenaltyCount: 2 })}
        actions={mockGameActions()}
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
        actions={mockGameActions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText(/4 in hat/)).toBeInTheDocument()
    expect(screen.getByText('+2 this turn')).toBeInTheDocument()
  })

  it('shows the round + mode label on the Describer turn', () => {
    render(
      <PlayView
        view={playView({ youId: 'p1' })}
        actions={mockGameActions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText('Round 1 · Alias')).toBeInTheDocument()
  })

  it('keeps the Hat count visible before the Turn starts (awaiting start)', () => {
    // The Hat count is a persistent pill (issue 74), so it shows on every Play route — not only the
    // active Turn. Awaiting-start previously had no count at all.
    render(
      <PlayView
        view={playView({
          youId: 'p1',
          hatSize: 7,
          turn: { phase: 'awaitingStart', teamId: 't1', describerId: 'p1' },
        })}
        actions={mockGameActions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText(/7 in hat/)).toBeInTheDocument()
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
        actions={mockGameActions()}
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
        actions={mockGameActions()}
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
    const acts = mockGameActions()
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
        actions={mockGameActions()}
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
    const acts = mockGameActions()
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
    const acts = mockGameActions()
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
    const acts = mockGameActions()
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
        actions={mockGameActions()}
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
        actions={mockGameActions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.queryByText(/Iris, shout your guesses!/),
    ).not.toBeInTheDocument()
    expect(screen.getByText(/Mara is describing/)).toBeInTheDocument()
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
        actions={mockGameActions()}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTraffic}
        onLeave={vi.fn()}
      />,
    )

    const maraInScoreboard = screen
      .getAllByText('Mara')
      .find((el) => el.closest('[class*="bg-toy-red"]'))
    const irisInScoreboard = screen
      .getAllByText('Iris')
      .find((el) => el.closest('[class*="bg-toy-red"]'))
    expect(maraInScoreboard).toBeDefined()
    expect(irisInScoreboard).toBeDefined()
    expect(screen.queryByText('Reds')).not.toBeInTheDocument()
  })

  it('shows the scoreboard intermission between rounds, never the Entry', () => {
    // Round 1 ended: an intermission with no active Turn. The view shows the round subtotals and
    // running totals while it counts down to the auto-advance — and must not leak any Entry.
    const view = playView({
      youId: 'p1',
      round: 1,
      hatSize: 12,
      turn: null,
      intermissionDeadline: Date.now() + 8000,
      roundScores: [{ t1: 2, t2: 1 }],
      scores: { t1: 2, t2: 1 },
    })
    render(
      <PlayView
        view={view}
        actions={mockGameActions()}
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
    // The upcoming Round's mode and the persistent Hat count both show at intermission (issue 74).
    expect(screen.getByText('Next up: Round 2 · Charades')).toBeInTheDocument()
    expect(screen.getByText(/12 in hat/)).toBeInTheDocument()
    expect(screen.queryByText('Marie Curie')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Got it/ }),
    ).not.toBeInTheDocument()
  })

  it('offers Start now during intermission and calls startNextRound', () => {
    const act = mockGameActions()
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
        actions={mockGameActions()}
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
    expect(
      screen.getByRole('slider', { name: 'Brush size' }),
    ).toBeInTheDocument()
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
        actions={mockGameActions()}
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
    const acts = mockGameActions()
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
        actions={mockGameActions()}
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
        actions={mockGameActions()}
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
    expect(
      screen.queryByText(/Iris, shout your guesses!/),
    ).not.toBeInTheDocument()
    expect(screen.getByText(/Mara is describing/)).toBeInTheDocument()
    expect(
      screen.getByText(/Iris, watch and wait — Reds is up/),
    ).toBeInTheDocument()
  })

  it('keeps the canvas off for Charades Round 2', () => {
    render(
      <PlayView
        view={playView({ youId: 'p1', round: 2, round2Mode: 'charades' })}
        actions={mockGameActions()}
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
