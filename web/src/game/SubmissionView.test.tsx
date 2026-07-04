import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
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

  it('submits a trimmed entry via the Save button and clears the draft', () => {
    const acts = mockGameActions()
    render(
      <SubmissionView
        view={submissionStageView()}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    const input = screen.getByPlaceholderText(/Entry 1/)
    fireEvent.change(input, { target: { value: '  cat  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(acts.submitEntry).toHaveBeenCalledWith('cat')
    expect(input).toHaveValue('')
  })

  it('submits an entry on Enter', () => {
    const acts = mockGameActions()
    render(
      <SubmissionView
        view={submissionStageView()}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    const input = screen.getByPlaceholderText(/Entry 1/)
    fireEvent.change(input, { target: { value: 'dog' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(acts.submitEntry).toHaveBeenCalledWith('dog')
  })

  it('ignores a blank draft and disables Save', () => {
    const acts = mockGameActions()
    render(
      <SubmissionView
        view={submissionStageView()}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    const input = screen.getByPlaceholderText(/Entry 1/)
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(acts.submitEntry).not.toHaveBeenCalled()
  })

  it('hides the input and shows the done note once the limit is reached', () => {
    render(
      <SubmissionView
        view={submissionStageView({
          entriesPerPlayer: 2,
          myEntries: [
            { id: 'e1', text: 'cat' },
            { id: 'e2', text: 'dog' },
          ],
        })}
        actions={mockGameActions()}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.queryByPlaceholderText(/Entry/)).not.toBeInTheDocument()
    expect(screen.getByText(/All your entries are in/)).toBeInTheDocument()
  })

  it('shows roster progress and who the hat is waiting on', () => {
    render(
      <SubmissionView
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
        actions={mockGameActions()}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText('1/2')).toBeInTheDocument()
    expect(screen.getByText('Waiting on Theo')).toBeInTheDocument()
  })

  it('lists every pending player when more than one is still writing', () => {
    render(
      <SubmissionView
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
        actions={mockGameActions()}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText('2 still writing')).toBeInTheDocument()
    expect(screen.getByText('Theo')).toBeInTheDocument()
    expect(screen.getByText('Iris')).toBeInTheDocument()
    // The single-name prompt is not used once several players are pending.
    expect(screen.queryByText(/Waiting on/)).not.toBeInTheDocument()
  })

  it('renders the host start-play control when every player has submitted', () => {
    const acts = mockGameActions()
    render(
      <SubmissionView
        view={submissionStageView({
          submissionProgress: {
            doneCount: 1,
            totalPlayers: 1,
            players: [{ playerId: 'p1', count: 5, done: true }],
          },
        })}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Seal hat & start ▶' }))
    expect(acts.startPlay).toHaveBeenCalledTimes(1)
    expect(
      screen.queryByRole('button', { name: 'Start anyway ▶' }),
    ).not.toBeInTheDocument()
  })

  it('shows start-anyway instead of seal when remote players are still submitting', () => {
    const acts = mockGameActions()
    render(
      <SubmissionView
        view={submissionStageView({
          youId: 'p2',
          seatedPlayerIds: ['p1', 'p2'],
          myEntries: [
            { id: 'e1', text: 'a' },
            { id: 'e2', text: 'b' },
            { id: 'e3', text: 'c' },
            { id: 'e4', text: 'd' },
            { id: 'e5', text: 'e' },
          ],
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
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.queryByRole('button', { name: 'Seal hat & start ▶' }),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Waiting on Iris')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Start anyway ▶' }))
    expect(acts.startPlay).toHaveBeenCalledTimes(1)
  })

  it('hides the start-play control when this seat is not the host', () => {
    render(
      <SubmissionView
        view={submissionStageView({ youId: 'p2', hostId: 'p1' })}
        actions={mockGameActions()}
        onLeave={vi.fn()}
      />,
    )

    expect(
      screen.queryByRole('button', { name: 'Seal hat & start ▶' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Start anyway ▶' }),
    ).not.toBeInTheDocument()
  })

  it('shows roster-wide progress including remote players', () => {
    render(
      <SubmissionView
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
        actions={mockGameActions()}
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByText('2/3')).toBeInTheDocument()
    expect(screen.getByText('Waiting on Iris')).toBeInTheDocument()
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
    fireEvent.click(
      screen.getByRole('button', { name: "I'm Theo — continue ▶" }),
    )
    expect(acts.activatePlayer).toHaveBeenCalledWith('p2')
  })

  it('edits an existing entry via the pencil control', () => {
    const acts = mockGameActions()
    render(
      <SubmissionView
        view={submissionStageView({
          entriesPerPlayer: 2,
          myEntries: [{ id: 'e1', text: 'Marie Curei' }],
        })}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Edit entry' }))
    const input = screen.getByDisplayValue('Marie Curei')
    fireEvent.change(input, { target: { value: 'Marie Curie' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(acts.editEntry).toHaveBeenCalledWith('e1', 'Marie Curie')
  })

  it('does not emit an edit when the text is unchanged', () => {
    const acts = mockGameActions()
    render(
      <SubmissionView
        view={submissionStageView({
          entriesPerPlayer: 2,
          myEntries: [{ id: 'e1', text: 'cat' }],
        })}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Edit entry' }))
    const input = screen.getByDisplayValue('cat')
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(acts.editEntry).not.toHaveBeenCalled()
  })

  it('removes an entry via the delete control', () => {
    const acts = mockGameActions()
    render(
      <SubmissionView
        view={submissionStageView({
          entriesPerPlayer: 2,
          myEntries: [{ id: 'e1', text: 'cat' }],
        })}
        actions={acts}
        onLeave={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Remove entry' }))
    expect(acts.removeEntry).toHaveBeenCalledWith('e1')
  })

  it('disables edit and delete controls when the connection is offline', () => {
    render(
      <SubmissionView
        view={submissionStageView({
          entriesPerPlayer: 2,
          myEntries: [{ id: 'e1', text: 'cat' }],
        })}
        actions={mockGameActions()}
        connectionOffline
        onLeave={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: 'Edit entry' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Remove entry' })).toBeDisabled()
  })
})
