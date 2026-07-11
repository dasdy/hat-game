import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import i18n from '../i18n'
import SubmissionProgress from './SubmissionProgress'
import { submissionStageView } from './testFixtures'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('SubmissionProgress', () => {
  it('shows roster progress and who the hat is waiting on', () => {
    render(
      <SubmissionProgress
        view={submissionStageView({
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
              teamId: 't2',
              isHost: false,
              connected: true,
            },
          ],
          submissionProgress: {
            doneCount: 1,
            totalPlayers: 2,
            players: [
              { playerId: 'p1', count: 5, done: true },
              { playerId: 'p2', count: 0, done: false },
            ],
          },
        })}
      />,
    )

    expect(screen.getByText('1/2')).toBeInTheDocument()
    expect(screen.getByText('Waiting on Theo')).toBeInTheDocument()
  })

  it('lists every pending player when more than one is still writing', () => {
    render(
      <SubmissionProgress
        view={submissionStageView({
          youId: 'p1',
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
              teamId: 't2',
              isHost: false,
              connected: true,
            },
            {
              id: 'p3',
              nickname: 'Iris',
              teamId: 't1',
              isHost: false,
              connected: true,
            },
          ],
          submissionProgress: {
            doneCount: 1,
            totalPlayers: 3,
            players: [
              { playerId: 'p1', count: 5, done: true },
              { playerId: 'p2', count: 0, done: false },
              { playerId: 'p3', count: 2, done: false },
            ],
          },
        })}
      />,
    )

    expect(screen.getByText('2 still writing')).toBeInTheDocument()
    expect(screen.getByText('Theo')).toBeInTheDocument()
    expect(screen.getByText('Iris')).toBeInTheDocument()
    // The single-name prompt is not used once several players are pending.
    expect(screen.queryByText(/Waiting on/)).not.toBeInTheDocument()
  })

  it('shows roster-wide progress including remote players', () => {
    render(
      <SubmissionProgress
        view={submissionStageView({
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
            totalPlayers: 2,
            players: [
              { playerId: 'p1', count: 5, done: true },
              { playerId: 'p2', count: 5, done: true },
            ],
          },
        })}
      />,
    )

    expect(screen.getByText('2/3')).toBeInTheDocument()
    expect(screen.getByText('Waiting on Iris')).toBeInTheDocument()
  })
})
