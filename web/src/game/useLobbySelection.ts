import { useState } from 'react'
import type { GameActions } from './connection'
import type { GameView } from './gameView'
import type { RosterPlayer } from './protocol'

export interface UseLobbySelectionOptions {
  view: GameView
  actions: Pick<
    GameActions,
    'pickTeam' | 'assignTeam' | 'renamePlayer' | 'removePlayer'
  >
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
  moveToTeam: (playerId: string, teamId: string) => void
  renamePlayer: (playerId: string, name: string) => void
  canKickPlayer: (player: RosterPlayer) => boolean
  kickPlayer: (playerId: string) => void
  isPlayerPicked: (playerId: string) => boolean
  canPickChip: (player: RosterPlayer) => boolean
  pickedPlayerName: string
  showDropTarget: (teamId: string) => boolean
  clearPicked: () => void
  draggingId: string | null
  beginDrag: (playerId: string) => void
  endDrag: () => void
  hostControls: boolean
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
  const [draggingId, setDraggingId] = useState<string | null>(null)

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

  // The single gated path that both tap-to-assign and drag-and-drop route through:
  // your own seat uses pickTeam (self-service), any other permitted seat uses assignTeam
  // (host, or a co-seated Player on this shared device).
  function moveToTeam(playerId: string, teamId: string) {
    const player = players.find((p) => p.id === playerId)
    if (!player || !canPickPlayer(player) || player.teamId === teamId) {
      return
    }
    if (!hostControls && playerId === view.youId) {
      actions.pickTeam(teamId)
    } else if (hostControls || seatedOnDevice(playerId)) {
      actions.assignTeam(playerId, teamId)
    }
  }

  function assignToTeam(teamId: string) {
    if (autoSelectPlayer && view.youId) {
      moveToTeam(view.youId, teamId)
      return
    }
    if (!picked) {
      return
    }
    moveToTeam(picked.playerId, teamId)
    setPicked(null)
  }

  function beginDrag(playerId: string) {
    const player = players.find((p) => p.id === playerId)
    if (!player || !canPickPlayer(player)) {
      return
    }
    setDraggingId(playerId)
  }

  function endDrag() {
    setDraggingId(null)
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

  function canKickPlayer(player: RosterPlayer): boolean {
    return hostControls && !player.isHost && player.id !== view.youId
  }

  function kickPlayer(playerId: string): void {
    actions.removePlayer(playerId)
  }

  return {
    picked,
    pickedPlayer: pickedPlayer ?? null,
    autoSelectPlayer,
    canPickPlayer,
    pickPlayer,
    assignToTeam,
    moveToTeam,
    renamePlayer: actions.renamePlayer,
    canKickPlayer,
    kickPlayer,
    isPlayerPicked,
    canPickChip,
    pickedPlayerName,
    showDropTarget,
    clearPicked: () => {
      setPicked(null)
    },
    draggingId,
    beginDrag,
    endDrag,
    hostControls,
  }
}
