import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import TimerDial from './TimerDial'
import { TIMER_DIAL_CIRCUMFERENCE, timerDialOffset } from './timerDialUtils'

afterEach(() => {
  cleanup()
})

describe('TimerDial', () => {
  it('renders the remaining seconds', () => {
    render(
      <TimerDial size={80} seconds={42} stroke="#e63946" totalSeconds={60} />,
    )
    expect(screen.getByText('42')).toBeInTheDocument()
  })

  it('derives dash offset from totalSeconds when set', () => {
    const { container } = render(
      <TimerDial size={80} seconds={30} stroke="#e63946" totalSeconds={60} />,
    )
    const progress = container.querySelector('circle[stroke="#e63946"]')
    expect(progress).toHaveAttribute(
      'stroke-dashoffset',
      String(timerDialOffset(30, 60)),
    )
  })

  it('uses an explicit offset when totalSeconds is omitted', () => {
    const { container } = render(
      <TimerDial size={80} seconds={15} stroke="#457b9d" offset={99} />,
    )
    const progress = container.querySelector('circle[stroke="#457b9d"]')
    expect(progress).toHaveAttribute('stroke-dashoffset', '99')
  })

  it('sets stroke dasharray to the dial circumference', () => {
    const { container } = render(
      <TimerDial size={80} seconds={10} stroke="#e63946" totalSeconds={60} />,
    )
    const progress = container.querySelector('circle[stroke="#e63946"]')
    expect(progress).toHaveAttribute(
      'stroke-dasharray',
      String(TIMER_DIAL_CIRCUMFERENCE),
    )
  })

  it('exposes the remaining time as a timer for screen readers', () => {
    render(
      <TimerDial size={80} seconds={42} stroke="#e63946" totalSeconds={60} />,
    )
    expect(screen.getByRole('timer')).toHaveAccessibleName('42 seconds left')
  })

  it('stays calm above 10 seconds and enters low time at 10', () => {
    const { rerender } = render(
      <TimerDial size={80} seconds={11} stroke="#e63946" totalSeconds={60} />,
    )
    expect(screen.getByRole('timer')).not.toHaveAttribute('data-low-time')
    rerender(
      <TimerDial size={80} seconds={10} stroke="#e63946" totalSeconds={60} />,
    )
    expect(screen.getByRole('timer')).toHaveAttribute('data-low-time', 'true')
  })
})
