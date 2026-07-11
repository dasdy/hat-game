import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import SubmissionHostControls from './SubmissionHostControls'
import { submissionStageView } from './testFixtures'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('SubmissionHostControls', () => {
  it('renders the seal-and-start control when every player has submitted', () => {
    const onStartPlay = vi.fn()
    render(
      <SubmissionHostControls
        view={submissionStageView({
          submissionProgress: {
            doneCount: 1,
            totalPlayers: 1,
            players: [{ playerId: 'p1', count: 5, done: true }],
          },
        })}
        connectionOffline={false}
        onStartPlay={onStartPlay}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Seal hat & start ▶' }))
    expect(onStartPlay).toHaveBeenCalledTimes(1)
    expect(
      screen.queryByRole('button', { name: 'Start anyway ▶' }),
    ).not.toBeInTheDocument()
  })

  it('shows start-anyway instead of seal when remote players are still submitting', () => {
    const onStartPlay = vi.fn()
    render(
      <SubmissionHostControls
        view={submissionStageView({
          youId: 'p2',
          seatedPlayerIds: ['p1', 'p2'],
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
          submissionProgress: {
            doneCount: 2,
            totalPlayers: 3,
            players: [
              { playerId: 'p1', count: 5, done: true },
              { playerId: 'p2', count: 5, done: true },
              { playerId: 'p3', count: 0, done: false },
            ],
          },
        })}
        connectionOffline={false}
        onStartPlay={onStartPlay}
      />,
    )

    expect(
      screen.queryByRole('button', { name: 'Seal hat & start ▶' }),
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Start anyway ▶' }))
    expect(onStartPlay).toHaveBeenCalledTimes(1)
  })

  it('renders nothing when this seat is not the host', () => {
    render(
      <SubmissionHostControls
        view={submissionStageView({ youId: 'p2', hostId: 'p1' })}
        connectionOffline={false}
        onStartPlay={vi.fn()}
      />,
    )

    expect(
      screen.queryByRole('button', { name: 'Seal hat & start ▶' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Start anyway ▶' }),
    ).not.toBeInTheDocument()
  })
})
