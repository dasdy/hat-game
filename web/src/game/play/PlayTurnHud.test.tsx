import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { TurnTally } from './PlayTurnHud'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('TurnTally', () => {
  it('shows only the Turn score before anything is discarded', () => {
    render(<TurnTally turnScore={0} penaltyCount={0} />)
    expect(screen.getByText('+0 this turn')).toBeInTheDocument()
    expect(screen.queryByText(/discarded/)).not.toBeInTheDocument()
  })

  it('adds the discard count as a second segment in Easy', () => {
    render(<TurnTally turnScore={2} penaltyCount={3} penaltyMode="easy" />)
    expect(screen.getByText('+2 this turn')).toBeInTheDocument()
    expect(screen.getByText('↩ 3 discarded')).toBeInTheDocument()
  })

  it('names Penalties and a negative score in Hard', () => {
    render(<TurnTally turnScore={-1} penaltyCount={1} penaltyMode="hard" />)
    expect(screen.getByText('-1 this turn')).toBeInTheDocument()
    expect(screen.getByText('⚑ 1 penalty')).toBeInTheDocument()
  })
})
