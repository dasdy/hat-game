import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import { playInProgressView, turnRecapView } from '../testFixtures'
import TurnClockAnnouncer from './TurnClockAnnouncer'

const NOW = 1_700_000_000_000

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  await i18n.changeLanguage('en')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function inProgress(deadline: number) {
  const view = playInProgressView()
  if (!view.turn) {
    throw new Error('fixture has no Turn')
  }
  return { ...view, turn: { ...view.turn, deadline } }
}

describe('TurnClockAnnouncer', () => {
  it('stays silent while the clock has more than 10 seconds', () => {
    render(<TurnClockAnnouncer view={inProgress(NOW + 30_000)} />)
    expect(screen.getByRole('status')).toHaveTextContent('')
  })

  it('speaks the 10 and 5 second marks once each', () => {
    render(<TurnClockAnnouncer view={inProgress(NOW + 12_000)} />)
    const region = screen.getByRole('status')

    act(() => {
      vi.advanceTimersByTime(2_250)
    })
    expect(region).toHaveTextContent('10 seconds left')

    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    // No new mark at 9: the region keeps the last announcement instead of counting.
    expect(region).toHaveTextContent('10 seconds left')

    act(() => {
      vi.advanceTimersByTime(4_000)
    })
    expect(region).toHaveTextContent('5 seconds left')
  })

  it('speaks only the nearest mark when joining inside the window', () => {
    render(<TurnClockAnnouncer view={inProgress(NOW + 4_000)} />)
    expect(screen.getByRole('status')).toHaveTextContent('4 seconds left')
  })

  it('says Time! when the Turn ends into a timeout recap', () => {
    const { rerender } = render(
      <TurnClockAnnouncer view={inProgress(NOW + 30_000)} />,
    )
    rerender(
      <TurnClockAnnouncer
        view={turnRecapView({
          turnRecap: { reason: 'timeout', turnScore: 0, wordsReturning: 0 },
        })}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Time!')
  })

  it('does not say Time! when the Hat empties', () => {
    const { rerender } = render(
      <TurnClockAnnouncer view={inProgress(NOW + 30_000)} />,
    )
    rerender(
      <TurnClockAnnouncer
        view={turnRecapView({
          turnRecap: { reason: 'hatEmpty', turnScore: 1, wordsReturning: 0 },
        })}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('')
  })
})
