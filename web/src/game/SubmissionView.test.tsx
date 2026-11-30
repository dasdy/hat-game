import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { ConfirmLeaveContext } from './confirmLeaveContext'
import SubmissionView from './SubmissionView'
import { mockGameActions, submissionStageView } from './testFixtures'

afterEach(() => {
  cleanup()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('SubmissionView', () => {
  it('addresses the active player in the header', () => {
    render(
      <SubmissionView
        view={submissionStageView()}
        actions={mockGameActions()}
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.getByRole('heading', { name: 'Mara, toss in your 5 entries' }),
    ).toBeInTheDocument()
  })

  it('composes the entry list, progress and host controls together', () => {
    render(
      <SubmissionView
        view={submissionStageView({
          submissionProgress: {
            doneCount: 1,
            totalPlayers: 1,
            players: [{ playerId: 'p1', count: 5, done: true }],
          },
        })}
        actions={mockGameActions()}
        onLeave={vi.fn()}
      />,
    )

    // Entry draft column, progress sidebar, and host start control all render.
    expect(screen.getByPlaceholderText(/Entry 1/)).toBeInTheDocument()
    expect(screen.getByText('1/1')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Seal hat & start ▶' }),
    ).toBeInTheDocument()
  })

  it('hands the device to the next unfinished seat on the color takeover', () => {
    const actions = mockGameActions()
    render(
      <SubmissionView
        view={submissionStageView({
          youId: 'p1',
          seatedPlayerIds: ['p1', 'p3'],
          players: [
            {
              id: 'p1',
              nickname: 'Mara',
              teamId: 't1',
              isHost: true,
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
            doneCount: 1,
            totalPlayers: 2,
            players: [
              { playerId: 'p1', count: 5, done: true },
              { playerId: 'p3', count: 0, done: false },
            ],
          },
        })}
        actions={actions}
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.getByRole('heading', { name: "Iris — you're up" }),
    ).toBeInTheDocument()
    // The Team is written out, and the takeover turns that Team's roster color (Blues, index 1).
    expect(screen.getByText('Blues')).toBeInTheDocument()
    expect(screen.getByText('Toss in your 5 entries')).toBeInTheDocument()
    expect(
      screen.getByText('Blues').closest('section')?.getAttribute('style'),
    ).toContain('rgb(255, 90, 95)')

    fireEvent.click(screen.getByRole('button', { name: "I'm Iris ▶" }))
    expect(actions.activatePlayer).toHaveBeenCalledWith('p3')
  })

  it('wires the leave control', () => {
    const onLeave = vi.fn()
    render(
      <SubmissionView
        view={submissionStageView()}
        actions={mockGameActions()}
        onLeave={onLeave}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    expect(onLeave).toHaveBeenCalledTimes(1)
  })

  it('asks before an online Leave, with Stay as the focused safe choice', () => {
    const onLeave = vi.fn()
    render(
      <ConfirmLeaveContext value={true}>
        <SubmissionView
          view={submissionStageView()}
          actions={mockGameActions()}
          onLeave={onLeave}
        />
      </ConfirmLeaveContext>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    expect(onLeave).not.toHaveBeenCalled()
    expect(
      screen.getByRole('group', {
        name: "Leave this game? You won't be able to rejoin it.",
      }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stay' })).toHaveFocus()

    fireEvent.click(screen.getByRole('button', { name: 'Stay' }))
    expect(screen.getByRole('button', { name: 'Leave' })).toHaveFocus()
    expect(onLeave).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    expect(onLeave).toHaveBeenCalledTimes(1)
  })

  it('gates a shared device behind a handoff once the active seat is done', () => {
    const acts = mockGameActions()
    render(
      <SubmissionView
        view={submissionStageView({
          youId: 'p1',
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
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.getByRole('heading', { name: "Theo — you're up" }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: "I'm Theo ▶" }))
    expect(acts.activatePlayer).toHaveBeenCalledWith('p2')
  })
})
