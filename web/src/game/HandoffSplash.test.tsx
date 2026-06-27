import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import HandoffSplash from './HandoffSplash'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('HandoffSplash', () => {
  it('prompts to pass the device to the named player and confirms on tap', () => {
    const onConfirm = vi.fn()
    render(<HandoffSplash playerName="Theo" onConfirm={onConfirm} />)

    expect(screen.getByText('Pass the device to')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: "Theo — you're up" }),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', { name: "I'm Theo — continue ▶" }),
    )
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('renders the optional context pill and a custom action label', () => {
    render(
      <HandoffSplash
        playerName="Iris"
        context="Submission"
        actionLabel="Start describing"
        onConfirm={vi.fn()}
      />,
    )

    expect(screen.getByText('Submission')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Start describing' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /continue/ }),
    ).not.toBeInTheDocument()
  })
})
