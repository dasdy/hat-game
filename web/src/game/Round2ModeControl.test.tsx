import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import Round2ModeControl from './Round2ModeControl'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('Round2ModeControl', () => {
  it('lets the host switch Round 2 mode', () => {
    const onSelect = vi.fn()
    render(
      <Round2ModeControl
        round2Mode="charades"
        hostControls
        onSelect={onSelect}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Drawing' }))
    expect(onSelect).toHaveBeenCalledWith('drawing')
  })

  it('shows read-only labels for non-hosts', () => {
    render(
      <Round2ModeControl
        round2Mode="drawing"
        hostControls={false}
        onSelect={vi.fn()}
      />,
    )

    expect(screen.getByText('Drawing')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Drawing' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Charades' }),
    ).not.toBeInTheDocument()
  })
})
