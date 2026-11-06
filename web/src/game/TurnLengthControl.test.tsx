import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import type { TurnDurationsSec } from './protocol'
import TurnLengthControl from './TurnLengthControl'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

function renderControl(
  overrides: {
    turnDurationsSec?: TurnDurationsSec
    hostControls?: boolean
    onCommit?: (value: TurnDurationsSec) => void
  } = {},
) {
  const onCommit = overrides.onCommit ?? vi.fn()
  const result = render(
    <TurnLengthControl
      turnDurationsSec={overrides.turnDurationsSec ?? [60, 60, 60]}
      round2Mode="drawing"
      hostControls={overrides.hostControls ?? true}
      onCommit={onCommit}
    />,
  )
  return { ...result, onCommit }
}

function slider(round: number) {
  return screen.getAllByRole('slider')[round - 1]
}

describe('TurnLengthControl', () => {
  it('summarizes all three Rounds in the chip', () => {
    renderControl({ turnDurationsSec: [45, 90, 30] })

    expect(screen.getByLabelText('Round 1 · Alias: 45s')).toBeInTheDocument()
    expect(screen.getByLabelText('Round 2 · Drawing: 90s')).toBeInTheDocument()
    expect(
      screen.getByLabelText('Round 3 · One-word Alias: 30s'),
    ).toBeInTheDocument()
  })

  it('sends all three Rounds once, on Done', () => {
    const { onCommit } = renderControl()

    fireEvent.click(screen.getByRole('button', { name: /Edit/ }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(slider(1)).toHaveAttribute('min', '30')
    expect(slider(1)).toHaveAttribute('max', '120')
    expect(slider(1)).toHaveAttribute('step', '15')

    fireEvent.change(slider(2), { target: { value: '90' } })
    fireEvent.change(slider(3), { target: { value: '30' } })
    expect(onCommit).not.toHaveBeenCalled()
    // The chip previews the draft while the popover is open.
    expect(screen.getByLabelText('Round 2 · Drawing: 90s')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Done/ }))
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith([60, 90, 30])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('sends nothing when Done leaves the values unchanged', () => {
    const { onCommit } = renderControl({ turnDurationsSec: [60, 90, 30] })

    fireEvent.click(screen.getByRole('button', { name: /Edit/ }))
    fireEvent.change(slider(1), { target: { value: '75' } })
    fireEvent.change(slider(1), { target: { value: '60' } })
    fireEvent.click(screen.getByRole('button', { name: /Done/ }))

    expect(onCommit).not.toHaveBeenCalled()
  })

  it('resets the draft to the 60s default', () => {
    const { onCommit } = renderControl({ turnDurationsSec: [45, 90, 30] })

    fireEvent.click(screen.getByRole('button', { name: /Edit/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Reset all to 60s' }))
    fireEvent.click(screen.getByRole('button', { name: /Done/ }))

    expect(onCommit).toHaveBeenCalledWith([60, 60, 60])
  })

  it('discards the draft on Escape', () => {
    const { onCommit } = renderControl()

    fireEvent.click(screen.getByRole('button', { name: /Edit/ }))
    fireEvent.change(slider(1), { target: { value: '120' } })
    fireEvent.keyDown(slider(1), { key: 'Escape' })

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Round 1 · Alias: 60s')).toBeInTheDocument()
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('is read-only for non-Hosts and after roster lock', () => {
    renderControl({ hostControls: false, turnDurationsSec: [45, 90, 30] })

    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Round 2 · Drawing: 90s')).toBeInTheDocument()
  })

  it('drops an open draft when host controls go away', () => {
    const { onCommit, rerender } = renderControl()

    fireEvent.click(screen.getByRole('button', { name: /Edit/ }))
    fireEvent.change(slider(1), { target: { value: '120' } })
    rerender(
      <TurnLengthControl
        turnDurationsSec={[60, 60, 60]}
        round2Mode="drawing"
        hostControls={false}
        onCommit={onCommit}
      />,
    )

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Round 1 · Alias: 60s')).toBeInTheDocument()
    expect(onCommit).not.toHaveBeenCalled()
  })
})
