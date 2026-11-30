import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import type { GameView } from './gameView'
import LobbyView from './LobbyView'
import type { GameStatus } from './useGame'
import { lobbyReadyView, mockGameActions } from './testFixtures'

const mockActions = mockGameActions()

function renderLobby(
  overrides: {
    status?: GameStatus
    view?: GameView
    connectionOffline?: boolean
  } = {},
) {
  return render(
    <LobbyView
      joinCode="HATX7"
      link="http://localhost/?code=HATX7"
      status={overrides.status ?? 'joined'}
      view={overrides.view ?? lobbyReadyView()}
      actions={mockActions}
      connectionOffline={overrides.connectionOffline}
      onLeave={vi.fn()}
    />,
  )
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('LobbyView', () => {
  it.each([
    {
      name: 'offline',
      overrides: { status: 'closed' as const, connectionOffline: true },
      enabled: false,
    },
    {
      name: 'ready host roster',
      overrides: {},
      enabled: true,
    },
    {
      name: 'FFA with two players',
      overrides: {
        view: lobbyReadyView({
          playFormat: 'freeForAll',
          players: lobbyReadyView()
            .players.slice(0, 2)
            .map((player) => ({
              ...player,
              teamId: '',
            })),
        }),
      },
      enabled: true,
    },
  ])('lock and start $name', ({ overrides, enabled }) => {
    renderLobby(overrides)
    const startButton = screen.getByRole('button', {
      name: /Lock teams & write words/,
    })
    if (enabled) {
      expect(startButton).not.toBeDisabled()
    } else {
      expect(startButton).toBeDisabled()
    }
  })

  it('turns the invite into the share-the-code state while the Host is alone online', () => {
    const view = lobbyReadyView()
    renderLobby({ view: { ...view, players: view.players.slice(0, 1) } })
    expect(
      screen.getByRole('heading', { name: 'Share this code in the call chat' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Nobody else is here yet/)).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Copy invite link' }),
    ).toBeInTheDocument()
  })

  it('keeps the compact invite once a second Player joins', () => {
    renderLobby()
    expect(
      screen.queryByRole('heading', {
        name: 'Share this code in the call chat',
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Copy invite link' }),
    ).toBeInTheDocument()
  })

  it('shows disconnected hint in the lobby header when closed', () => {
    renderLobby({ status: 'closed' })

    expect(
      screen.getByText('Disconnected — trying to recover…'),
    ).toBeInTheDocument()
  })

  it('keeps a three-digit translated Turn duration on one line', async () => {
    await i18n.changeLanguage('uk')
    renderLobby({ view: lobbyReadyView({ turnDurationsSec: [105, 60, 45] }) })

    expect(screen.getByLabelText('Раунд 1 · Еліас: 105 с')).toHaveClass(
      'whitespace-nowrap',
    )
  })

  it('shows host controls on a shared device when the host seat is seated here', () => {
    renderLobby({
      view: lobbyReadyView({
        youId: 'p2',
        seatedPlayerIds: ['p1', 'p2'],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: '',
            isHost: true,
            connected: true,
          },
          {
            id: 'p2',
            nickname: 'Theo',
            teamId: '',
            isHost: false,
            connected: true,
          },
          ...lobbyReadyView().players.slice(2),
        ],
      }),
    })

    expect(
      screen.getByRole('button', { name: /Lock teams & write words/ }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Pass the device to/i)).not.toBeInTheDocument()
  })

  it('picks a team in one tap when this device has a single player', () => {
    renderLobby({
      view: lobbyReadyView({
        youId: 'p3',
        hostId: 'p1',
        seatedPlayerIds: [],
        players: lobbyReadyView().players.map((player) =>
          player.id === 'p3' ? { ...player, teamId: '' } : player,
        ),
      }),
    })

    expect(screen.getByText('selected')).toBeInTheDocument()
    fireEvent.click(
      screen.getAllByRole('button', { name: /move Iris here/i })[0],
    )

    expect(mockActions.pickTeam).toHaveBeenCalledWith('t1')
    expect(mockActions.assignTeam).not.toHaveBeenCalled()
  })

  it('assigns any seated player when the host uses team drop', () => {
    renderLobby({
      view: lobbyReadyView({
        youId: 'p2',
        seatedPlayerIds: ['p1', 'p2'],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: '',
            isHost: true,
            connected: true,
          },
          {
            id: 'p2',
            nickname: 'Theo',
            teamId: '',
            isHost: false,
            connected: true,
          },
          ...lobbyReadyView().players.slice(2),
        ],
      }),
    })

    fireEvent.click(screen.getByRole('button', { name: 'Mara' }))
    fireEvent.click(
      screen.getAllByRole('button', { name: /move Mara here/i })[0],
    )

    expect(mockActions.assignTeam).toHaveBeenCalledWith('p1', 't1')
    expect(mockActions.pickTeam).not.toHaveBeenCalled()
  })

  it('hides team columns in Free-for-all', () => {
    renderLobby({
      view: lobbyReadyView({
        playFormat: 'freeForAll',
        players: lobbyReadyView().players.map((player) => ({
          ...player,
          teamId: '',
        })),
      }),
    })

    expect(screen.queryByText('Team 1')).not.toBeInTheDocument()
    expect(screen.getByText('🎒 Players')).toBeInTheDocument()
    expect(screen.queryByText('Add a team')).not.toBeInTheDocument()
  })

  it('shows confirmation before switching to Free-for-all with assignments', () => {
    renderLobby()

    fireEvent.click(screen.getByRole('button', { name: 'Free-for-all' }))
    expect(screen.getByText(/clears all team assignments/i)).toBeInTheDocument()
    expect(mockActions.setPlayFormat).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Switch' }))
    expect(mockActions.setPlayFormat).toHaveBeenCalledWith('freeForAll')
  })

  // Bulk roster controls (issue 96). The deal itself lives in the engines; these pin the Host-only
  // gating, the confirm asymmetry, and that a landed command drops a held tap-to-move selection.
  it('shows bulk roster controls to the host in Teams only', () => {
    renderLobby()
    expect(
      screen.getByRole('button', { name: 'Shuffle players' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Everyone to the Bench' }),
    ).toBeInTheDocument()

    cleanup()
    renderLobby({
      view: lobbyReadyView({
        playFormat: 'freeForAll',
        players: lobbyReadyView().players.map((player) => ({
          ...player,
          teamId: '',
        })),
      }),
    })
    expect(
      screen.queryByRole('button', { name: 'Shuffle players' }),
    ).not.toBeInTheDocument()
  })

  it('hides bulk roster controls from non-hosts', () => {
    renderLobby({ view: lobbyReadyView({ youId: 'p2' }) })

    expect(
      screen.queryByRole('button', { name: 'Shuffle players' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Everyone to the Bench' }),
    ).not.toBeInTheDocument()
  })

  it('shuffles without confirmation', () => {
    renderLobby()

    fireEvent.click(screen.getByRole('button', { name: 'Shuffle players' }))
    expect(mockActions.shuffleAssignments).toHaveBeenCalledTimes(1)

    // Re-pressable until the teams look fun: no prompt in the way.
    fireEvent.click(screen.getByRole('button', { name: 'Shuffle players' }))
    expect(mockActions.shuffleAssignments).toHaveBeenCalledTimes(2)
  })

  it('confirms before sending everyone back to the bench', () => {
    renderLobby()

    fireEvent.click(
      screen.getByRole('button', { name: 'Everyone to the Bench' }),
    )
    expect(mockActions.resetAssignments).not.toHaveBeenCalled()
    expect(screen.getByText(/back to the Bench\?/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Clear teams' }))
    expect(mockActions.resetAssignments).toHaveBeenCalledTimes(1)
  })

  it('cancels the bench reset without sending the command', () => {
    renderLobby()

    fireEvent.click(
      screen.getByRole('button', { name: 'Everyone to the Bench' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(mockActions.resetAssignments).not.toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: 'Everyone to the Bench' }),
    ).toBeInTheDocument()
  })

  it('hides the bench reset when nobody has a team', () => {
    renderLobby({
      view: lobbyReadyView({
        players: lobbyReadyView().players.map((player) => ({
          ...player,
          teamId: '',
        })),
      }),
    })

    expect(
      screen.queryByRole('button', { name: 'Everyone to the Bench' }),
    ).not.toBeInTheDocument()
    // Shuffle stays live — the Bench is exactly the roster it exists to deal out.
    expect(
      screen.getByRole('button', { name: 'Shuffle players' }),
    ).not.toBeDisabled()
  })

  it('drops a held tap-to-move selection when a shuffle lands', () => {
    renderLobby()

    fireEvent.click(screen.getByRole('button', { name: 'Theo' }))
    expect(screen.getByText(/Moving Theo/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Shuffle players' }))
    expect(screen.queryByText(/Moving Theo/)).not.toBeInTheDocument()
  })

  it('lets the host switch Round 2 to Drawing', () => {
    renderLobby()

    fireEvent.click(screen.getByRole('button', { name: 'Drawing' }))
    expect(mockActions.updateSettings).toHaveBeenCalledWith({
      round2Mode: 'drawing',
    })
  })

  it('shows remove control for non-host device seats only', () => {
    renderLobby({
      view: lobbyReadyView({
        youId: 'p1',
        seatedPlayerIds: ['p1', 'p2'],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: '',
            isHost: true,
            connected: true,
          },
          {
            id: 'p2',
            nickname: 'Theo',
            teamId: '',
            isHost: false,
            connected: true,
          },
          ...lobbyReadyView().players.slice(2),
        ],
      }),
    })

    // The on-device roster is collapsed by default; "manage" expands it.
    expect(
      screen.queryByRole('button', { name: 'Remove Theo from this device' }),
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /manage/i }))

    expect(
      screen.getByRole('button', { name: 'Remove Theo from this device' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Remove Mara from this device' }),
    ).not.toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', { name: 'Remove Theo from this device' }),
    )
    expect(mockActions.removePlayer).toHaveBeenCalledWith('p2')
  })

  it('adds a guest on this device from the bench', () => {
    renderLobby()

    fireEvent.click(screen.getByRole('button', { name: '+ Add player' }))
    fireEvent.change(screen.getByPlaceholderText(/name/i), {
      target: { value: 'Priya' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(mockActions.addPlayer).toHaveBeenCalledWith('Priya')
  })

  it('shows unassigned players on the bench, not on a team', () => {
    renderLobby({
      view: lobbyReadyView({
        players: lobbyReadyView().players.map((player) =>
          player.id === 'p4' ? { ...player, teamId: '' } : player,
        ),
      }),
    })

    // The bench caption is present and Jonas (now un-teamed) sits there.
    expect(screen.getByText(/🎒 Bench/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Jonas' })).toBeInTheDocument()
  })

  it('assigns a player to the team it is dropped on', () => {
    renderLobby({
      view: lobbyReadyView({
        players: lobbyReadyView().players.map((player) =>
          player.id === 'p4' ? { ...player, teamId: '' } : player,
        ),
      }),
    })

    const chip = screen.getByRole('button', { name: 'Jonas' })
    fireEvent.dragStart(chip, {
      dataTransfer: { setData: vi.fn(), effectAllowed: '' },
    })
    // Team 1's column is the drop target; dropping there assigns Jonas to it.
    const teamHeading = screen.getByRole('button', { name: /Team 1/ })
    const teamCard = teamHeading.closest<HTMLElement>('div[class*="min-h"]')
    if (!teamCard) {
      throw new Error('team card drop target not found')
    }
    fireEvent.dragOver(teamCard)
    fireEvent.drop(teamCard)

    expect(mockActions.assignTeam).toHaveBeenCalledWith('p4', 't1')
  })

  it.each([
    {
      name: 'host',
      youId: 'p1',
      seatedPlayerIds: ['p1'],
      kickVisible: true,
    },
    {
      name: 'non-host',
      youId: 'p3',
      seatedPlayerIds: ['p3'],
      kickVisible: false,
    },
  ])('kick visibility for $name', ({ youId, seatedPlayerIds, kickVisible }) => {
    renderLobby({
      view: lobbyReadyView({ youId, seatedPlayerIds }),
    })
    if (kickVisible) {
      expect(
        screen.getByRole('button', { name: 'Remove Iris from the lobby' }),
      ).toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Remove Mara from the lobby' }),
      ).not.toBeInTheDocument()
      fireEvent.click(
        screen.getByRole('button', { name: 'Remove Iris from the lobby' }),
      )
      // Kick asks first; Keep is focused so a second tap or Enter changes nothing.
      expect(mockActions.removePlayer).not.toHaveBeenCalled()
      expect(screen.getByRole('button', { name: 'Keep' })).toHaveFocus()
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
      expect(mockActions.removePlayer).toHaveBeenCalledWith('p3')
    } else {
      expect(
        screen.queryByRole('button', { name: /Remove .* from the lobby/ }),
      ).not.toBeInTheDocument()
    }
  })

  it('cancels a kick with Keep or Escape and returns focus to the kick control', () => {
    renderLobby({
      view: lobbyReadyView({ youId: 'p1', seatedPlayerIds: ['p1'] }),
    })
    const kick = () =>
      screen.getByRole('button', { name: 'Remove Iris from the lobby' })

    fireEvent.click(kick())
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }))
    expect(kick()).toHaveFocus()

    fireEvent.click(kick())
    fireEvent.keyDown(screen.getByRole('button', { name: 'Keep' }), {
      key: 'Escape',
    })
    expect(kick()).toHaveFocus()
    expect(mockActions.removePlayer).not.toHaveBeenCalled()
  })
})
