import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChunkyButton, Sticker, Stepper } from '../toybox/ui'
import type { GameActions, GameView } from './connection'
import { canHostCommands, lobbyStartBlockReason } from './connection'
import DeviceSeatsPanel from './DeviceSeatsPanel'
import { LobbySelectionProvider } from './LobbySelectionContext'
import {
  MAX_ENTRIES_PER_PLAYER,
  MAX_TEAMS,
  MAX_TURN_DURATION_SEC,
  MIN_ENTRIES_PER_PLAYER,
  MIN_TEAMS,
  MIN_TURN_DURATION_SEC,
  TURN_DURATION_STEP_SEC,
} from './lobbyBounds'
import type { PlayFormat, Round2Mode, RosterPlayer } from './protocol'
import PlayFormatControl from './PlayFormatControl'
import PlayerChip from './PlayerChip'
import TeamColumn from './TeamColumn'
import { useLobbySelection } from './useLobbySelection'
import type { GameStatus } from './useGame'

const TEAM_COLORS = [
  '#3d8bff',
  '#ff5a5f',
  '#2ec27e',
  '#9b6dff',
  '#ff9f43',
  '#00b8d4',
]

interface LobbyViewProps {
  mode?: 'online' | 'local'
  joinCode: string
  link: string
  status: GameStatus
  view: GameView
  actions: GameActions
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
  onLeave,
}: LobbyViewProps) {
  const isLocal = mode === 'local'
  const { t } = useTranslation()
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
    // Only confirm when the switch would discard state: Free-for-all drops existing Team
    // assignments. Switching back to Teams discards nothing (FFA holds no assignments), so it
    // applies without a prompt — players simply pick teams again.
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
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-4xl font-bold">{t('flow.lobby.title')}</h1>
            <p className="mt-1 text-base font-medium opacity-60">
              {status === 'closed'
                ? t('flow.lobby.disconnected')
                : isFFA
                  ? t('flow.lobby.hintFFA')
                  : pickedPlayer && !selection.autoSelectPlayer
                    ? t('flow.lobby.hintMoving', {
                        name: pickedPlayer.nickname,
                      })
                    : selection.autoSelectPlayer
                      ? t('flow.lobby.hintPickTeam')
                      : t('flow.lobby.hintIdle')}
            </p>
          </div>
          <div className="flex flex-col items-end gap-2">
            {!isLocal && (
              <>
                <div className="border-ink flex items-center gap-2.5 rounded-2xl border-4 bg-white px-4 py-2 text-xl font-bold">
                  {t('flow.lobby.code')}{' '}
                  <span className="text-toy-red tracking-wide">{joinCode}</span>
                </div>
                <ChunkyButton
                  variant="white"
                  className="px-4 py-2 text-sm"
                  onClick={() => void copyLink()}
                >
                  {copied
                    ? t('flow.lobby.linkCopied')
                    : t('flow.lobby.copyLink')}
                </ChunkyButton>
              </>
            )}
            <div className="text-sm font-semibold opacity-55">
              {t('flow.lobby.players', { count: players.length })}
            </div>
          </div>
        </div>

        {!isFFA && unassigned.length > 0 && (
          <Sticker className="mb-5 p-4">
            <p className="mb-2 text-sm font-semibold opacity-60">
              {t('flow.lobby.unassignedHint', {
                names: unassigned.map((player) => player.nickname).join(', '),
              })}
            </p>
            <div className="flex flex-wrap gap-2">
              {unassigned.map((player) => (
                <PlayerChip key={player.id} player={player} teamId="" />
              ))}
            </div>
          </Sticker>
        )}

        {status === 'joined' && !isLocal && (
          <DeviceSeatsPanel
            players={players}
            seatedIds={view.seatedPlayerIds}
            hostId={view.hostId}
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
        )}

        {isLocal && hostControls && view.stage === 'configuration' && (
          <Sticker className="mb-5 p-4">
            <p className="mb-2 text-sm font-semibold opacity-60">
              {t('flow.local.addPlayer')}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {addingPlayer ? (
                <form
                  className="flex flex-wrap items-center gap-2"
                  onSubmit={(event) => {
                    event.preventDefault()
                    const name = extraNickname.trim()
                    if (name) {
                      actions.addPlayer(name)
                      setExtraNickname('')
                      setAddingPlayer(false)
                    }
                  }}
                >
                  <input
                    type="text"
                    value={extraNickname}
                    onChange={(event) => {
                      setExtraNickname(event.target.value)
                    }}
                    className="border-ink rounded-xl border-3 px-3 py-2 text-base font-medium"
                    placeholder={t('flow.local.playerNickname')}
                  />
                  <ChunkyButton
                    variant="green"
                    className="px-4 py-2 text-sm"
                    type="submit"
                  >
                    {t('flow.local.addPlayerConfirm')}
                  </ChunkyButton>
                  <ChunkyButton
                    variant="white"
                    className="px-4 py-2 text-sm"
                    type="button"
                    onClick={() => {
                      setAddingPlayer(false)
                      setExtraNickname('')
                    }}
                  >
                    {t('flow.local.cancel')}
                  </ChunkyButton>
                </form>
              ) : (
                <ChunkyButton
                  variant="green"
                  className="px-4 py-2 text-sm"
                  onClick={() => {
                    setAddingPlayer(true)
                  }}
                >
                  {t('flow.local.addPlayer')}
                </ChunkyButton>
              )}
            </div>
          </Sticker>
        )}

        <div className="flex items-start gap-5">
          <div className="flex flex-1 flex-wrap content-start gap-[18px]">
            {isFFA ? (
              <Sticker className="min-h-[232px] min-w-[240px] flex-[1_1_240px] p-4">
                <p className="mb-3 text-sm font-semibold opacity-60">
                  {t('flow.lobby.roster')}
                </p>
                <div className="flex flex-col gap-2.5">
                  {players.map((player) => (
                    <PlayerChip
                      key={player.id}
                      player={player}
                      teamId={player.teamId}
                      readOnly
                    />
                  ))}
                  {players.length === 0 && (
                    <div className="px-0.5 py-1 text-sm font-medium opacity-50">
                      {t('flow.lobby.noPlayers')}
                    </div>
                  )}
                </div>
              </Sticker>
            ) : (
              <>
                {teams.map((team, index) => (
                  <TeamColumn
                    key={team.id}
                    team={team}
                    color={TEAM_COLORS[index % TEAM_COLORS.length]}
                    players={playersOnTeam(team.id)}
                    hostControls={hostControls}
                    editing={editing}
                    canRemove={
                      hostControls &&
                      teams.length > MIN_TEAMS &&
                      playersOnTeam(team.id).length === 0
                    }
                    onStartRename={() => {
                      setEditing(team.id)
                    }}
                    onRename={(name) => {
                      actions.renameTeam(team.id, name)
                    }}
                    onEndRename={() => {
                      setEditing(null)
                    }}
                    onRemove={() => {
                      actions.removeTeam(team.id)
                    }}
                  />
                ))}
                {hostControls && (
                  <button
                    type="button"
                    onClick={() => {
                      actions.addTeam()
                    }}
                    className="text-ink flex min-h-[232px] min-w-[240px] flex-[1_1_240px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[22px] border-[5px] border-dashed border-[#b9b09a] bg-white/40"
                    style={{ maxWidth: 360 }}
                  >
                    <span className="text-[34px] leading-none">＋</span>
                    <span className="text-[17px] font-bold">
                      {t('flow.lobby.addTeam')}
                    </span>
                  </button>
                )}
              </>
            )}
          </div>

          <Sticker className="flex w-[290px] flex-none flex-col gap-4 p-[18px]">
            <div className="text-xl font-bold">{t('flow.lobby.settings')}</div>
            <PlayFormatControl
              playFormat={playFormat}
              hostControls={hostControls}
              pendingFormat={pendingFormat}
              onRequest={requestPlayFormat}
              onConfirm={confirmPlayFormatSwitch}
              onCancel={() => {
                setPendingFormat(null)
              }}
            />
            <Round2ModeControl
              round2Mode={view.round2Mode}
              hostControls={hostControls}
              onSelect={(mode) => {
                actions.updateSettings({ round2Mode: mode })
              }}
            />
            <Stepper
              label={t('flow.lobby.entriesEach')}
              value={String(view.entriesPerPlayer)}
              onDecrement={
                hostControls
                  ? () => {
                      const next = view.entriesPerPlayer - 1
                      if (next >= MIN_ENTRIES_PER_PLAYER) {
                        actions.updateSettings({ entriesPerPlayer: next })
                      }
                    }
                  : undefined
              }
              onIncrement={
                hostControls
                  ? () => {
                      const next = view.entriesPerPlayer + 1
                      if (next <= MAX_ENTRIES_PER_PLAYER) {
                        actions.updateSettings({ entriesPerPlayer: next })
                      }
                    }
                  : undefined
              }
              decrementDisabled={
                !hostControls || view.entriesPerPlayer <= MIN_ENTRIES_PER_PLAYER
              }
              incrementDisabled={
                !hostControls || view.entriesPerPlayer >= MAX_ENTRIES_PER_PLAYER
              }
            />
            <Stepper
              label={t('flow.lobby.turnLength')}
              value={t('flow.lobby.turnLengthSec', {
                count: view.turnDurationSec,
              })}
              valueWidth="w-16"
              onDecrement={
                hostControls
                  ? () => {
                      const next = view.turnDurationSec - TURN_DURATION_STEP_SEC
                      if (next >= MIN_TURN_DURATION_SEC) {
                        actions.updateSettings({ turnDurationSec: next })
                      }
                    }
                  : undefined
              }
              onIncrement={
                hostControls
                  ? () => {
                      const next = view.turnDurationSec + TURN_DURATION_STEP_SEC
                      if (next <= MAX_TURN_DURATION_SEC) {
                        actions.updateSettings({ turnDurationSec: next })
                      }
                    }
                  : undefined
              }
              decrementDisabled={
                !hostControls || view.turnDurationSec <= MIN_TURN_DURATION_SEC
              }
              incrementDisabled={
                !hostControls || view.turnDurationSec >= MAX_TURN_DURATION_SEC
              }
            />
            {!isFFA && (
              <div>
                <div className="mb-1.5 text-sm font-semibold opacity-60">
                  {t('flow.lobby.teamCount')}
                </div>
                <div className="text-3xl font-bold">{teams.length}</div>
                <p className="mt-1 text-xs font-medium opacity-50">
                  {t('flow.lobby.teamCountHint', {
                    min: MIN_TEAMS,
                    max: MAX_TEAMS,
                  })}
                </p>
              </div>
            )}
            {hostControls ? (
              <>
                {startBlock && (
                  <p className="text-sm font-medium opacity-60">
                    {t(startBlock.key, startBlock.params)}
                  </p>
                )}
                <ChunkyButton
                  className="mt-0.5 rounded-2xl border-4 py-3.5 text-xl"
                  disabled={!canStart}
                  onClick={() => {
                    actions.lockRoster()
                  }}
                >
                  {t('flow.lobby.lockStart')}
                </ChunkyButton>
              </>
            ) : (
              <p className="text-sm font-medium opacity-60">
                {t('flow.lobby.waiting')}
              </p>
            )}
          </Sticker>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onLeave}
            className="text-base font-semibold underline opacity-60"
          >
            {t('flow.lobby.leave')}
          </button>
        </div>
      </section>
    </LobbySelectionProvider>
  )
}

function Round2ModeControl({
  round2Mode,
  hostControls,
  onSelect,
}: {
  round2Mode: Round2Mode
  hostControls: boolean
  onSelect: (mode: Round2Mode) => void
}) {
  const { t } = useTranslation()
  return (
    <div>
      <div className="mb-1.5 text-sm font-semibold opacity-60">
        {t('flow.lobby.round2Mode')}
      </div>
      <div className="flex gap-2">
        {(['charades', 'drawing'] as const).map((mode) => {
          const active = round2Mode === mode
          const labelKey =
            mode === 'charades'
              ? 'flow.lobby.round2Charades'
              : 'flow.lobby.round2Drawing'
          if (hostControls) {
            return (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  onSelect(mode)
                }}
                className={`flex-1 rounded-xl border-3 px-2 py-2 text-sm font-bold ${
                  active
                    ? 'border-ink bg-toy-yellow'
                    : 'border-ink/30 bg-white opacity-70'
                }`}
              >
                {t(labelKey)}
              </button>
            )
          }
          return (
            <span
              key={mode}
              className={`flex-1 rounded-xl border-3 px-2 py-2 text-center text-sm font-bold ${
                active ? 'border-ink bg-white' : 'border-transparent opacity-40'
              }`}
            >
              {t(labelKey)}
            </span>
          )
        })}
      </div>
    </div>
  )
}
