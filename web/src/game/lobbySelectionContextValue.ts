import { createContext } from 'react'
import type { RosterPlayer } from './protocol'

export interface LobbySelectionContextValue {
  youId: string | null | undefined
  seatedIds: string[]
  isPlayerPicked: (playerId: string) => boolean
  canPickChip: (player: RosterPlayer) => boolean
  pickPlayer: (teamId: string, playerId: string) => void
  assignToTeam: (teamId: string) => void
  moveToTeam: (playerId: string, teamId: string) => void
  renamePlayer: (playerId: string, name: string) => void
  pickedPlayerName: string
  showDropTarget: (teamId: string) => boolean
  draggingId: string | null
  beginDrag: (playerId: string) => void
  endDrag: () => void
}

export const LobbySelectionContext =
  createContext<LobbySelectionContextValue | null>(null)
