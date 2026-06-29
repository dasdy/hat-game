import { useState } from 'react'
import type { GameActions, GameView } from './connection'
import { canHostCommands, lobbyStartBlockReason } from './connection'
import { LobbySelectionProvider } from './LobbySelectionContext'
import type { PlayFormat, RosterPlayer } from './protocol'
import { useLobbySelection } from './useLobbySelection'
import type { GameStatus } from './useGame'
import LobbyAlerts from './LobbyAlerts'
import LobbyFooter from './LobbyFooter'
import LobbyHeader from './LobbyHeader'
import LobbyHostSettings from './LobbyHostSettings'
import LobbyRoster from './LobbyRoster'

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
 * The live lobby: team columns that update as Players pick teams and the Host reassigns.
 * Connection and stage routing live in GameRouter; this view renders Configuration only.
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
  const [addingPlayer, setAddingPlayer] = useState(false)
  const [extraNickname, setExtraNickname] = useState('')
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
  const unassigned = players.filter((player) => player.teamId === '')
  const pickedPlayer = selection.pickedPlayer

  function playersOnTeam(teamId: string): RosterPlayer[] {
    return players.filter((player) => player.teamId === teamId)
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

        <LobbyAlerts
          isLocal={isLocal}
          isFFA={isFFA}
          status={status}
          view={view}
          hostControls={hostControls}
          unassigned={unassigned}
          addingPlayer={addingPlayer}
          extraNickname={extraNickname}
          onExtraNicknameChange={setExtraNickname}
          onStartAdding={() => {
            setAddingPlayer(true)
          }}
          onCancelAdding={() => {
            setAddingPlayer(false)
          }}
          onAddPlayer={(name) => {
            actions.addPlayer(name)
            setExtraNickname('')
            setAddingPlayer(false)
          }}
          onRemovePlayer={(playerId) => {
            actions.removePlayer(playerId)
          }}
        />

        <div className="flex items-start gap-5">
          <LobbyRoster
            isFFA={isFFA}
            players={players}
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

          <LobbyHostSettings
            view={view}
            isFFA={isFFA}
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
        </div>

        <LobbyFooter onLeave={onLeave} />
      </section>
    </LobbySelectionProvider>
  )
}
