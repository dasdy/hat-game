import { useMemo, useState } from 'react'
import type { GameActions } from './connection'
import type { GameView } from './gameView'
import { canHostCommands, lobbyStartBlockReason } from './connection'
import { LobbySelectionProvider } from './LobbySelectionContext'
import type { PlayFormat, RosterPlayer } from './protocol'
import { useLobbySelection } from './useLobbySelection'
import type { GameStatus } from './useGame'
import LobbyBench from './LobbyBench'
import LobbyFooter from './LobbyFooter'
import LobbyHeader from './LobbyHeader'
import LobbyHostSettings from './LobbyHostSettings'
import LobbyRoster from './LobbyRoster'

const NO_PLAYERS: RosterPlayer[] = []

interface LobbyViewProps {
  mode?: 'online' | 'local'
  joinCode: string
  link: string
  status: GameStatus
  view: GameView
  actions: GameActions
  connectionOffline?: boolean
  onLeave: () => void
}

/**
 * The live lobby: a bench of un-teamed Players above team columns that double as
 * drag-and-drop targets, plus the host settings bar. Connection and stage routing
 * live in GameRouter; this view renders Configuration only.
 */
export default function LobbyView({
  mode = 'online',
  joinCode,
  link,
  status,
  view,
  actions,
  connectionOffline = false,
  onLeave,
}: LobbyViewProps) {
  const isLocal = mode === 'local'
  const [copied, setCopied] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [pendingFormat, setPendingFormat] = useState<PlayFormat | null>(null)

  const players = view.players
  const teams = view.teams
  const playFormat = view.playFormat
  const isFFA = playFormat === 'freeForAll'
  const hostControls = canHostCommands(view)
  const selection = useLobbySelection({
    view,
    actions,
    hostControls,
    isFFA,
  })

  const startBlock = lobbyStartBlockReason(view)
  const canStart = hostControls && !startBlock
  const pickedPlayer = selection.pickedPlayer

  const deviceCount = Math.max(view.seatedPlayerIds.length, view.youId ? 1 : 0)
  const canAddGuest = isLocal
    ? hostControls && view.stage === 'configuration'
    : status === 'joined'
  const canManageSeats =
    !isLocal && status === 'joined' && view.seatedPlayerIds.length > 1

  // Group the roster once per render instead of re-filtering for every team (LobbyRoster reads this
  // several times per team — the column, its remove-eligibility check, etc.) (issue 63).
  const playersByTeam = useMemo(() => {
    const map = new Map<string, RosterPlayer[]>()
    for (const player of players) {
      if (player.teamId === '') {
        continue
      }
      const list = map.get(player.teamId)
      if (list) {
        list.push(player)
      } else {
        map.set(player.teamId, [player])
      }
    }
    return map
  }, [players])

  function playersOnTeam(teamId: string): RosterPlayer[] {
    return playersByTeam.get(teamId) ?? NO_PLAYERS
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      window.setTimeout(() => {
        setCopied(false)
      }, 1500)
    } catch {
      // Clipboard access can be denied; the link stays visible for manual copying.
    }
  }

  function formatSwitchNeedsConfirm(next: PlayFormat): boolean {
    if (next === 'freeForAll') {
      return players.some((player) => player.teamId !== '')
    }
    return false
  }

  function requestPlayFormat(next: PlayFormat) {
    if (next === playFormat) {
      return
    }
    if (formatSwitchNeedsConfirm(next)) {
      setPendingFormat(next)
      return
    }
    actions.setPlayFormat(next)
  }

  function confirmPlayFormatSwitch() {
    if (pendingFormat) {
      actions.setPlayFormat(pendingFormat)
      setPendingFormat(null)
      selection.clearPicked()
    }
  }

  return (
    <LobbySelectionProvider view={view} selection={selection}>
      <section className="min-h-full px-11 py-9">
        <LobbyHeader
          isLocal={isLocal}
          status={status}
          isFFA={isFFA}
          joinCode={joinCode}
          copied={copied}
          playerCount={players.length}
          hintMovingName={pickedPlayer?.nickname}
          autoSelectPlayer={selection.autoSelectPlayer}
          onCopyLink={() => {
            void copyLink()
          }}
        />

        <LobbyBench
          isFFA={isFFA}
          players={players}
          seatedIds={view.seatedPlayerIds}
          hostId={view.hostId}
          deviceCount={deviceCount}
          canAddGuest={canAddGuest}
          canManageSeats={canManageSeats}
          hostControls={hostControls}
          onAddPlayer={(name) => {
            actions.addPlayer(name)
          }}
          onRemovePlayer={(playerId) => {
            actions.removePlayer(playerId)
          }}
          onResetAssignments={() => {
            actions.resetAssignments()
            selection.clearPicked()
          }}
          onShuffleAssignments={() => {
            actions.shuffleAssignments()
            selection.clearPicked()
          }}
        />

        {!isFFA && (
          <LobbyRoster
            teams={teams}
            hostControls={hostControls}
            editing={editing}
            playersOnTeam={playersOnTeam}
            onStartRename={setEditing}
            onRename={(teamId, name) => {
              actions.renameTeam(teamId, name)
            }}
            onEndRename={() => {
              setEditing(null)
            }}
            onRemoveTeam={(teamId) => {
              actions.removeTeam(teamId)
            }}
            onAddTeam={() => {
              actions.addTeam()
            }}
          />
        )}

        <LobbyHostSettings
          view={view}
          hostControls={hostControls}
          canStart={canStart && !connectionOffline}
          startBlock={startBlock}
          pendingFormat={pendingFormat}
          onRequestPlayFormat={requestPlayFormat}
          onConfirmPlayFormatSwitch={confirmPlayFormatSwitch}
          onCancelPlayFormatSwitch={() => {
            setPendingFormat(null)
          }}
          actions={actions}
        />

        <LobbyFooter onLeave={onLeave} />
      </section>
    </LobbySelectionProvider>
  )
}
