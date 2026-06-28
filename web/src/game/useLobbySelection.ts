import { useState } from 'react'
import type { GameActions, GameView } from './connection'
import type { RosterPlayer } from './protocol'

export interface UseLobbySelectionOptions {
  view: GameView
  actions: Pick<GameActions, 'pickTeam' | 'assignTeam'>
  hostControls: boolean
  isFFA: boolean
}

export interface UseLobbySelectionResult {
  picked: { teamId: string; playerId: string } | null
  pickedPlayer: RosterPlayer | null
  autoSelectPlayer: boolean
  canPickPlayer: (player: RosterPlayer) => boolean
  pickPlayer: (teamId: string, playerId: string) => void
  assignToTeam: (teamId: string) => void
  isPlayerPicked: (playerId: string) => boolean
  canPickChip: (player: RosterPlayer) => boolean
  pickedPlayerName: string
  showDropTarget: (teamId: string) => boolean
  clearPicked: () => void
}

export function useLobbySelection({
  view,
  actions,
  hostControls,
  isFFA,
}: UseLobbySelectionOptions): UseLobbySelectionResult {
  const [picked, setPicked] = useState<{
    teamId: string
    playerId: string
  } | null>(null)

  const players = view.players
  const seatedCount = Math.max(view.seatedPlayerIds.length, view.youId ? 1 : 0)
  const isSinglePlayerDevice = seatedCount <= 1
  const autoSelectPlayer =
    view.stage === 'configuration' &&
    !hostControls &&
    isSinglePlayerDevice &&
    !isFFA

  const yourPlayer = view.youId
    ? players.find((player) => player.id === view.youId)
    : null
  const pickedPlayer = picked
    ? players.find((player) => player.id === picked.playerId)
    : null
  const pickedPlayerName = autoSelectPlayer
    ? (yourPlayer?.nickname ?? '')
    : (pickedPlayer?.nickname ?? '')

  function seatedOnDevice(playerId: string): boolean {
    return view.seatedPlayerIds.includes(playerId)
  }

  function canPickPlayer(player: RosterPlayer): boolean {
    if (hostControls) {
      return true
    }
    return player.id === view.youId || seatedOnDevice(player.id)
  }

  function pickPlayer(teamId: string, playerId: string) {
    const player = players.find((p) => p.id === playerId)
    if (!player || !canPickPlayer(player)) {
      return
    }
    if (autoSelectPlayer && playerId === view.youId) {
      return
    }
    setPicked((current) =>
      current?.teamId === teamId && current.playerId === playerId
        ? null
        : { teamId, playerId },
    )
  }

  function assignToTeam(teamId: string) {
    if (autoSelectPlayer && view.youId) {
      const me = players.find((p) => p.id === view.youId)
      if (me && me.teamId !== teamId) {
        actions.pickTeam(teamId)
      }
      return
    }
    if (!picked) {
      return
    }
    const { playerId } = picked
    if (hostControls || seatedOnDevice(playerId)) {
      if (!hostControls && playerId === view.youId) {
        actions.pickTeam(teamId)
      } else {
        actions.assignTeam(playerId, teamId)
      }
    }
    if (!autoSelectPlayer) {
      setPicked(null)
    }
  }

  function isPlayerPicked(playerId: string): boolean {
    return (
      picked?.playerId === playerId ||
      (autoSelectPlayer && playerId === view.youId)
    )
  }

  function canPickChip(player: RosterPlayer): boolean {
    return canPickPlayer(player)
  }

  function showDropTarget(teamId: string): boolean {
    return (
      (autoSelectPlayer && (yourPlayer?.teamId ?? '') !== teamId) ||
      Boolean(picked && picked.teamId !== teamId)
    )
  }

  return {
    picked,
    pickedPlayer: pickedPlayer ?? null,
    autoSelectPlayer,
    canPickPlayer,
    pickPlayer,
    assignToTeam,
    isPlayerPicked,
    canPickChip,
    pickedPlayerName,
    showDropTarget,
    clearPicked: () => {
      setPicked(null)
    },
  }
}
