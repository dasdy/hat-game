import { type ReactNode } from 'react'
import {
  LobbySelectionContext,
  type LobbySelectionContextValue,
} from './lobbySelectionContextValue'
import type { UseLobbySelectionResult } from './useLobbySelection'

export function LobbySelectionProvider({
  view,
  selection,
  children,
}: {
  view: { youId: string | null | undefined; seatedPlayerIds: string[] }
  selection: UseLobbySelectionResult
  children: ReactNode
}) {
  const value: LobbySelectionContextValue = {
    youId: view.youId,
    seatedIds: view.seatedPlayerIds,
    isPlayerPicked: selection.isPlayerPicked,
    canPickChip: selection.canPickChip,
    pickPlayer: selection.pickPlayer,
    assignToTeam: selection.assignToTeam,
    moveToTeam: selection.moveToTeam,
    renamePlayer: selection.renamePlayer,
    pickedPlayerName: selection.pickedPlayerName,
    showDropTarget: selection.showDropTarget,
    draggingId: selection.draggingId,
    beginDrag: selection.beginDrag,
    endDrag: selection.endDrag,
  }

  return (
    <LobbySelectionContext.Provider value={value}>
      {children}
    </LobbySelectionContext.Provider>
  )
}
