import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../i18n'
import LanguageSwitcher from './LanguageSwitcher'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('LanguageSwitcher', () => {
  it('marks the active locale with aria-pressed', () => {
    render(<LanguageSwitcher />)

    expect(screen.getByRole('button', { name: 'EN' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: 'UA' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('switches locale on click', async () => {
    render(<LanguageSwitcher />)

    fireEvent.click(screen.getByRole('button', { name: 'UA' }))
    await waitFor(() => {
      expect(i18n.language).toBe('uk')
    })

    expect(screen.getByRole('button', { name: 'UA' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })
})
