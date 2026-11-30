import { useCallback, useMemo, useState } from 'react'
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
import LobbyInvite from './LobbyInvite'
import LobbyRoster from './LobbyRoster'
import LobbyStartBar from './LobbyStartBar'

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
 * The live lobby (layout A, "board and host rail"): a Bench strip above team columns that double
 * as drag-and-drop targets, beside a rail with the invite, the rules, and Lock & start. Connection and stage routing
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
  const [rulesOpen, setRulesOpen] = useState(false)
  const closeRules = useCallback(() => {
    setRulesOpen(false)
  }, [])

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
  // Online with nobody but the Host: the invite turns into the share-the-code empty state.
  const alone = !isLocal && players.length <= 1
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
      {/*
        Lobby layout A: the shared board on the left, the Host's rail on the right (invite, rules,
        Lock & start pinned to its bottom). Below lg both columns dissolve (`contents`) into one
        flex column and `order` interleaves them: invite, title, Bench, teams, rules summary,
        Leave, and a sticky Start bar.
      */}
      <section className="flex min-h-full flex-col gap-5 px-4 pt-14 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-8 lg:px-11 lg:pt-16 lg:pb-9">
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-5">
          <div className="order-2">
            <LobbyHeader
              status={status}
              isFFA={isFFA}
              alone={alone}
              hintMovingName={pickedPlayer?.nickname}
              autoSelectPlayer={selection.autoSelectPlayer}
            />
          </div>

          <div className="order-3">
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
          </div>

          {!isFFA && (
            <div className="order-4">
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
            </div>
          )}

          <div className="order-6">
            <LobbyFooter onLeave={onLeave} />
          </div>
        </div>

        <aside className="lg:border-ink contents lg:sticky lg:top-6 lg:flex lg:max-h-[calc(100vh-3rem)] lg:flex-col lg:rounded-[22px] lg:border-[5px] lg:bg-white lg:shadow-[6px_6px_0_#1a1a2e]">
          <div className="border-ink lg:border-ink/20 order-1 rounded-[18px] border-4 bg-white px-4 py-3 shadow-[4px_4px_0_#1a1a2e] lg:rounded-t-[17px] lg:rounded-b-none lg:border-0 lg:border-b-4 lg:border-dashed lg:px-5 lg:py-4 lg:shadow-none">
            <LobbyInvite
              isLocal={isLocal}
              joinCode={joinCode}
              copied={copied}
              players={players}
              alone={alone}
              onCopyLink={() => {
                void copyLink()
              }}
            />
          </div>
          <div className="order-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-5 lg:py-1">
            <LobbyHostSettings
              view={view}
              hostControls={hostControls}
              pendingFormat={pendingFormat}
              sheetOpen={rulesOpen}
              onOpenSheet={() => {
                setRulesOpen(true)
              }}
              onCloseSheet={closeRules}
              onRequestPlayFormat={requestPlayFormat}
              onConfirmPlayFormatSwitch={confirmPlayFormatSwitch}
              onCancelPlayFormatSwitch={() => {
                setPendingFormat(null)
              }}
              actions={actions}
            />
          </div>
          <div className="order-7 mt-auto">
            <LobbyStartBar
              hostControls={hostControls}
              canStart={canStart && !connectionOffline}
              startBlock={startBlock}
              onStart={() => {
                actions.lockRoster()
              }}
            />
          </div>
        </aside>
      </section>
    </LobbySelectionProvider>
  )
}
