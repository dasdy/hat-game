import { useMemo, useState } from 'react'
import type { GameActions } from '../../game/connection'
import type { GameView } from '../../game/gameView'
import { noopActions } from './mockViews'

// Indexed by the current Team count, so the fixture's two Teams are followed by Green.
const TEAM_NAMES = [
  'Team Blue',
  'Team Red',
  'Team Green',
  'Team Purple',
  'Team Orange',
  'Team Teal',
  'Team Pink',
]

// Module-level so ids stay unique across remounts; only event handlers bump it.
let mockSeq = 0
function nextMockId(prefix: string): string {
  mockSeq += 1
  return `${prefix}-mock-${mockSeq.toString()}`
}

/**
 * Keeps the Toybox Lobby clickable: the lobby commands patch a local copy of the fixture so the
 * shipped LobbyView re-renders as it would after a server update. It holds no rules of its own;
 * bounds, gating, and confirmations stay in the shipped components. Every other command is a noop.
 */
export function useMockLobby(initial: GameView): {
  view: GameView
  actions: GameActions
} {
  const [view, setView] = useState(initial)

  const actions = useMemo<GameActions>(() => {
    const setTeamOf = (playerId: string, teamId: string) => {
      setView((v) => ({
        ...v,
        players: v.players.map((p) =>
          p.id === playerId ? { ...p, teamId } : p,
        ),
      }))
    }

    return {
      ...noopActions,
      pickTeam: (teamId) => {
        if (initial.youId) setTeamOf(initial.youId, teamId)
      },
      assignTeam: setTeamOf,
      renameTeam: (teamId, name) => {
        setView((v) => ({
          ...v,
          teams: v.teams.map((t) => (t.id === teamId ? { ...t, name } : t)),
        }))
      },
      addTeam: (name) => {
        // Mint the id outside the updater: StrictMode runs updaters twice.
        const id = nextMockId('t')
        setView((v) => ({
          ...v,
          teams: [
            ...v.teams,
            {
              id,
              name: name ?? TEAM_NAMES[v.teams.length % TEAM_NAMES.length],
            },
          ],
        }))
      },
      removeTeam: (teamId) => {
        setView((v) => ({
          ...v,
          teams: v.teams.filter((t) => t.id !== teamId),
          players: v.players.map((p) =>
            p.teamId === teamId ? { ...p, teamId: '' } : p,
          ),
        }))
      },
      updateSettings: (payload) => {
        setView((v) => ({ ...v, ...payload }))
      },
      setPlayFormat: (playFormat) => {
        setView((v) => ({
          ...v,
          playFormat,
          players:
            playFormat === 'freeForAll'
              ? v.players.map((p) => ({ ...p, teamId: '' }))
              : v.players,
        }))
      },
      resetAssignments: () => {
        setView((v) => ({
          ...v,
          players: v.players.map((p) => ({ ...p, teamId: '' })),
        }))
      },
      shuffleAssignments: () => {
        setView((v) =>
          v.teams.length === 0
            ? v
            : {
                ...v,
                players: [...v.players]
                  .sort(() => Math.random() - 0.5)
                  .map((p, i) => ({
                    ...p,
                    teamId: v.teams[i % v.teams.length].id,
                  })),
              },
        )
      },
      addPlayer: (nickname) => {
        const id = nextMockId('p')
        setView((v) => ({
          ...v,
          players: [
            ...v.players,
            {
              id,
              nickname,
              teamId: '',
              isHost: false,
              connected: true,
            },
          ],
        }))
      },
      removePlayer: (playerId) => {
        setView((v) => ({
          ...v,
          players: v.players.filter((p) => p.id !== playerId),
        }))
      },
    }
  }, [initial.youId])

  return { view, actions }
}
