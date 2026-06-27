import { useContext } from 'react'
import {
  LobbySelectionContext,
  type LobbySelectionContextValue,
} from './lobbySelectionContextValue'

export function useLobbySelectionContext(): LobbySelectionContextValue {
  const value = useContext(LobbySelectionContext)
  if (!value) {
    throw new Error('useLobbySelectionContext requires LobbySelectionProvider')
  }
  return value
}
