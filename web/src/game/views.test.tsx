import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import NicknameView from './NicknameView'
import SplashView from './SplashView'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

const splashNoResume = {
  hasResumableGame: false,
  onPlayLocal: vi.fn(),
  onResumeLocal: vi.fn(),
  onAbandonResumableGame: vi.fn(),
}

describe('SplashView', () => {
  it('prefills a code from a shared link and joins with it', () => {
    const onJoin = vi.fn()
    render(
      <SplashView
        initialCode="HATX7"
        busy={false}
        error={null}
        onCreate={vi.fn()}
        onJoin={onJoin}
        {...splashNoResume}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Join game' }))
    expect(onJoin).toHaveBeenCalledWith('HATX7')
  })

  it('shows an error message when one is provided', () => {
    render(
      <SplashView
        busy={false}
        error="no game found for that code"
        onCreate={vi.fn()}
        onJoin={vi.fn()}
        {...splashNoResume}
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent(
      'no game found for that code',
    )
  })

  it('calls onAbandonResumableGame after abandon confirmation', () => {
    const onAbandonResumableGame = vi.fn()
    render(
      <SplashView
        busy={false}
        error={null}
        hasResumableGame={true}
        onCreate={vi.fn()}
        onJoin={vi.fn()}
        onPlayLocal={vi.fn()}
        onResumeLocal={vi.fn()}
        onAbandonResumableGame={onAbandonResumableGame}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Start over' }))
    fireEvent.click(screen.getByRole('button', { name: 'Abandon and return' }))
    expect(onAbandonResumableGame).toHaveBeenCalledOnce()
  })
})

describe('NicknameView', () => {
  it('prefills the nickname from storage and confirms it', () => {
    const onConfirm = vi.fn()
    render(
      <NicknameView
        joinCode="HATX7"
        initialNickname="Mara"
        onConfirm={onConfirm}
        onBack={vi.fn()}
      />,
    )

    const input = screen.getByLabelText('Your nickname')
    expect(input).toHaveValue('Mara')

    fireEvent.click(screen.getByRole('button', { name: 'Enter lobby ▶' }))
    expect(onConfirm).toHaveBeenCalledWith('Mara')
  })
})
