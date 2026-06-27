import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { translateErrorCode } from '../i18n/translateApiError'
import { ChunkyButton, Sticker, Stepper } from '../toybox/ui'
import { canHostCommands, lobbyStartBlockReason } from './connection'
import FinishedView from './FinishedView'
import PlayView from './PlayView'
import type { PlayFormat, Round2Mode, RosterPlayer, TeamWire } from './protocol'
import SubmissionView from './SubmissionView'
import { useGame } from './useGame'

interface LobbyViewProps {
  gameId: string
  joinCode: string
  link: string
  nickname: string
  onLeave: () => void
}

const TEAM_COLORS = [
  '#3d8bff',
  '#ff5a5f',
  '#2ec27e',
  '#9b6dff',
  '#ff9f43',
  '#00b8d4',
]

const MIN_ENTRIES_PER_PLAYER = 3
const MAX_ENTRIES_PER_PLAYER = 10
const MIN_TURN_DURATION_SEC = 30
const MAX_TURN_DURATION_SEC = 120
const TURN_DURATION_STEP_SEC = 15
const MIN_TEAMS = 2
const MAX_TEAMS = 6

/**
 * The live lobby: team columns that update as Players pick teams and the Host reassigns.
 * The connection is owned by this view via useGame, so leaving the lobby tears it down.
 */
export default function LobbyView({
  gameId,
  joinCode,
  link,
  nickname,
  onLeave,
}: LobbyViewProps) {
  const { t } = useTranslation()
  const { status, view, errorCode, actions, canvas, takeOver } = useGame(
    gameId,
    nickname,
  )
  const [copied, setCopied] = useState(false)
  const [picked, setPicked] = useState<{
    teamId: string
    playerId: string
  } | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [addingPlayer, setAddingPlayer] = useState(false)
  const [extraNickname, setExtraNickname] = useState('')
  const [pendingFormat, setPendingFormat] = useState<PlayFormat | null>(null)

  const players = view?.players ?? []
  const teams = view?.teams ?? []
  const playFormat = view?.playFormat ?? 'teams'
  const isFFA = playFormat === 'freeForAll'
  const hostControls = view ? canHostCommands(view) : false
  const seatedCount = view
    ? Math.max(view.seatedPlayerIds.length, view.youId ? 1 : 0)
    : 0
  const isSinglePlayerDevice = seatedCount <= 1
  const autoSelectPlayer =
    view?.stage === 'configuration' &&
    !hostControls &&
    isSinglePlayerDevice &&
    !isFFA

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

  if (status === 'error') {
    return (
      <Centered>
        <p role="alert" className="text-toy-red text-xl font-bold">
          {translateErrorCode(errorCode ?? 'unknown')}
        </p>
        <ChunkyButton variant="yellow" className="py-3" onClick={onLeave}>
          {t('flow.lobby.leave')}
        </ChunkyButton>
      </Centered>
    )
  }

  if (status === 'ended') {
    return (
      <Centered>
        <p className="text-xl font-bold">{t('flow.lobby.ended')}</p>
        <ChunkyButton className="py-3" onClick={onLeave}>
          {t('flow.lobby.leave')}
        </ChunkyButton>
      </Centered>
    )
  }

  if (status === 'superseded') {
    return (
      <Centered>
        <p role="alert" className="text-xl font-bold">
          {t('flow.lobby.supersededTitle')}
        </p>
        <p className="text-base font-medium opacity-60">
          {t('flow.lobby.supersededBody')}
        </p>
        <ChunkyButton variant="green" className="py-3" onClick={takeOver}>
          {t('flow.lobby.supersededAction')}
        </ChunkyButton>
        <ChunkyButton variant="yellow" className="py-3" onClick={onLeave}>
          {t('flow.lobby.leave')}
        </ChunkyButton>
      </Centered>
    )
  }

  if (view?.stage === 'submission') {
    return <SubmissionView view={view} actions={actions} onLeave={onLeave} />
  }

  if (view?.stage === 'play') {
    return (
      <PlayView
        view={view}
        actions={actions}
        canvas={canvas}
        onLeave={onLeave}
      />
    )
  }

  if (view?.stage === 'finished') {
    return <FinishedView view={view} onLeave={onLeave} />
  }

  if (!view) {
    return (
      <Centered>
        <p className="text-xl font-bold">
          {t('flow.lobby.startBlockedWaiting')}
        </p>
      </Centered>
    )
  }

  const gameView = view
  const startBlock = lobbyStartBlockReason(gameView)
  const canStart = hostControls && !startBlock
  const yourPlayer = gameView.youId
    ? players.find((player) => player.id === gameView.youId)
    : null

  const unassigned = players.filter((player) => player.teamId === '')
  const pickedPlayer = picked
    ? players.find((player) => player.id === picked.playerId)
    : null

  function playersOnTeam(teamId: string): RosterPlayer[] {
    return players.filter((player) => player.teamId === teamId)
  }

  function canPickPlayer(player: RosterPlayer): boolean {
    if (hostControls) {
      return true
    }
    return player.id === gameView.youId
  }

  function pickPlayer(teamId: string, playerId: string) {
    const player = players.find((p) => p.id === playerId)
    if (!player || !canPickPlayer(player)) {
      return
    }
    if (autoSelectPlayer && playerId === gameView.youId) {
      return
    }
    setPicked((current) =>
      current?.teamId === teamId && current.playerId === playerId
        ? null
        : { teamId, playerId },
    )
  }

  function assignToTeam(teamId: string) {
    if (autoSelectPlayer && gameView.youId) {
      const me = players.find((p) => p.id === gameView.youId)
      if (me && me.teamId !== teamId) {
        actions.pickTeam(teamId)
      }
      return
    }
    if (!picked) {
      return
    }
    const { playerId } = picked
    if (hostControls) {
      actions.assignTeam(playerId, teamId)
    } else {
      actions.pickTeam(teamId)
    }
    if (!autoSelectPlayer) {
      setPicked(null)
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
      setPicked(null)
    }
  }

  return (
    <section className="min-h-full px-11 py-9">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-4xl font-bold">{t('flow.lobby.title')}</h1>
          <p className="mt-1 text-base font-medium opacity-60">
            {status === 'closed'
              ? t('flow.lobby.disconnected')
              : isFFA
                ? t('flow.lobby.hintFFA')
                : pickedPlayer && !autoSelectPlayer
                  ? t('flow.lobby.hintMoving', { name: pickedPlayer.nickname })
                  : autoSelectPlayer
                    ? t('flow.lobby.hintPickTeam')
                    : t('flow.lobby.hintIdle')}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="border-ink flex items-center gap-2.5 rounded-2xl border-4 bg-white px-4 py-2 text-xl font-bold">
            {t('flow.lobby.code')}{' '}
            <span className="text-toy-red tracking-wide">{joinCode}</span>
          </div>
          <ChunkyButton
            variant="white"
            className="px-4 py-2 text-sm"
            onClick={() => void copyLink()}
          >
            {copied ? t('flow.lobby.linkCopied') : t('flow.lobby.copyLink')}
          </ChunkyButton>
          <div className="text-sm font-semibold opacity-55">
            {t('flow.lobby.players', { count: players.length })}
          </div>
        </div>
      </div>

      {!isFFA && unassigned.length > 0 && (
        <Sticker className="mb-5 p-4">
          <p className="mb-2 text-sm font-semibold opacity-60">
            {t('flow.lobby.unassigned')}
          </p>
          <div className="flex flex-wrap gap-2">
            {unassigned.map((player) => (
              <PlayerChip
                key={player.id}
                player={player}
                youId={gameView.youId}
                seatedIds={gameView.seatedPlayerIds}
                isPicked={
                  picked?.playerId === player.id ||
                  (autoSelectPlayer && player.id === gameView.youId)
                }
                canPick={canPickPlayer(player)}
                onPick={() => {
                  pickPlayer('', player.id)
                }}
              />
            ))}
          </div>
        </Sticker>
      )}

      {status === 'joined' && (
        <DeviceSeatsPanel
          players={players}
          seatedIds={gameView.seatedPlayerIds}
          hostId={gameView.hostId}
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
                    youId={gameView.youId}
                    seatedIds={gameView.seatedPlayerIds}
                    isPicked={false}
                    canPick={false}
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
                  youId={gameView.youId}
                  seatedIds={gameView.seatedPlayerIds}
                  hostControls={hostControls}
                  autoSelectPlayer={autoSelectPlayer}
                  yourTeamId={yourPlayer?.teamId ?? ''}
                  picked={picked}
                  pickedPlayerName={
                    autoSelectPlayer
                      ? (yourPlayer?.nickname ?? '')
                      : (pickedPlayer?.nickname ?? '')
                  }
                  editing={editing}
                  canRemove={
                    hostControls &&
                    teams.length > 2 &&
                    playersOnTeam(team.id).length === 0
                  }
                  onPickPlayer={pickPlayer}
                  onDrop={() => {
                    assignToTeam(team.id)
                  }}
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
            round2Mode={gameView.round2Mode}
            hostControls={hostControls}
            onSelect={(mode) => {
              actions.updateSettings({ round2Mode: mode })
            }}
          />
          <Stepper
            label={t('flow.lobby.entriesEach')}
            value={String(gameView.entriesPerPlayer)}
            onDecrement={
              hostControls
                ? () => {
                    const next = gameView.entriesPerPlayer - 1
                    if (next >= MIN_ENTRIES_PER_PLAYER) {
                      actions.updateSettings({ entriesPerPlayer: next })
                    }
                  }
                : undefined
            }
            onIncrement={
              hostControls
                ? () => {
                    const next = gameView.entriesPerPlayer + 1
                    if (next <= MAX_ENTRIES_PER_PLAYER) {
                      actions.updateSettings({ entriesPerPlayer: next })
                    }
                  }
                : undefined
            }
            decrementDisabled={
              !hostControls ||
              gameView.entriesPerPlayer <= MIN_ENTRIES_PER_PLAYER
            }
            incrementDisabled={
              !hostControls ||
              gameView.entriesPerPlayer >= MAX_ENTRIES_PER_PLAYER
            }
          />
          <Stepper
            label={t('flow.lobby.turnLength')}
            value={t('flow.lobby.turnLengthSec', {
              count: gameView.turnDurationSec,
            })}
            valueWidth="w-16"
            onDecrement={
              hostControls
                ? () => {
                    const next =
                      gameView.turnDurationSec - TURN_DURATION_STEP_SEC
                    if (next >= MIN_TURN_DURATION_SEC) {
                      actions.updateSettings({ turnDurationSec: next })
                    }
                  }
                : undefined
            }
            onIncrement={
              hostControls
                ? () => {
                    const next =
                      gameView.turnDurationSec + TURN_DURATION_STEP_SEC
                    if (next <= MAX_TURN_DURATION_SEC) {
                      actions.updateSettings({ turnDurationSec: next })
                    }
                  }
                : undefined
            }
            decrementDisabled={
              !hostControls || gameView.turnDurationSec <= MIN_TURN_DURATION_SEC
            }
            incrementDisabled={
              !hostControls || gameView.turnDurationSec >= MAX_TURN_DURATION_SEC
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
  )
}

function PlayFormatControl({
  playFormat,
  hostControls,
  pendingFormat,
  onRequest,
  onConfirm,
  onCancel,
}: {
  playFormat: PlayFormat
  hostControls: boolean
  pendingFormat: PlayFormat | null
  onRequest: (format: PlayFormat) => void
  onConfirm: () => void
  onCancel: () => void
}) {
  const { t } = useTranslation()

  // A confirmation is only ever raised for the switch to Free-for-all (it discards Team
  // assignments). Switching back to Teams discards nothing and applies without a prompt, so
  // there is no confirm-to-Teams message.
  if (pendingFormat === 'freeForAll') {
    return (
      <div className="rounded-xl border-3 border-[#ff9f43] bg-[#fff8ef] p-3">
        <p className="mb-3 text-sm font-medium">
          {t('flow.lobby.confirmFormatToFFA')}
        </p>
        <div className="flex flex-wrap gap-2">
          <ChunkyButton className="px-3 py-1.5 text-sm" onClick={onConfirm}>
            {t('flow.lobby.confirmFormatConfirm')}
          </ChunkyButton>
          <button
            type="button"
            onClick={onCancel}
            className="text-sm font-semibold underline opacity-60"
          >
            {t('flow.lobby.confirmFormatCancel')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-1.5 text-sm font-semibold opacity-60">
        {t('flow.lobby.playFormat')}
      </div>
      <div className="flex gap-2">
        {(['teams', 'freeForAll'] as const).map((format) => {
          const active = playFormat === format
          const labelKey =
            format === 'teams'
              ? 'flow.lobby.playFormatTeams'
              : 'flow.lobby.playFormatFreeForAll'
          if (hostControls) {
            return (
              <button
                key={format}
                type="button"
                onClick={() => {
                  onRequest(format)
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
              key={format}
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

// Round2ModeControl toggles the Round 2 conveyance between Charades (default) and Drawing (issue
// 11). Unlike the Play format it has no side effects (no Team reshuffle), so the switch applies
// immediately with no confirmation. Non-Hosts see the frozen selection read-only.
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

function TeamColumn({
  team,
  color,
  players,
  youId,
  seatedIds,
  hostControls,
  autoSelectPlayer,
  yourTeamId,
  picked,
  pickedPlayerName,
  editing,
  canRemove,
  onPickPlayer,
  onDrop,
  onStartRename,
  onRename,
  onEndRename,
  onRemove,
}: {
  team: TeamWire
  color: string
  players: RosterPlayer[]
  youId: string | null | undefined
  seatedIds: string[]
  hostControls: boolean
  autoSelectPlayer: boolean
  yourTeamId: string
  picked: { teamId: string; playerId: string } | null
  pickedPlayerName: string
  editing: string | null
  canRemove: boolean
  onPickPlayer: (teamId: string, playerId: string) => void
  onDrop: () => void
  onStartRename: () => void
  onRename: (name: string) => void
  onEndRename: () => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const [draftName, setDraftName] = useState(team.name)
  const showDropTarget =
    (autoSelectPlayer && yourTeamId !== team.id) ||
    Boolean(picked && picked.teamId !== team.id)

  function startRename() {
    setDraftName(team.name)
    onStartRename()
  }

  function commitRename() {
    const trimmed = draftName.trim()
    if (trimmed && trimmed !== team.name) {
      onRename(trimmed)
    } else {
      setDraftName(team.name)
    }
    onEndRename()
  }

  return (
    <div
      className="border-ink min-h-[232px] min-w-[240px] flex-[1_1_240px] rounded-[22px] border-[5px] p-4 shadow-[6px_6px_0_#1a1a2e]"
      style={{ background: color, maxWidth: 360 }}
    >
      <div className="mb-3.5 flex items-center justify-between gap-2 text-white">
        {editing === team.id ? (
          <input
            value={draftName}
            // Focus is user-initiated (they just clicked to rename this team),
            // not an on-load focus grab, so the a11y concern doesn't apply here.
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            onChange={(e) => {
              setDraftName(e.target.value)
            }}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitRename()
              }
            }}
            className="border-ink text-ink min-w-0 flex-1 rounded-[10px] border-[3px] bg-white px-2.5 py-1 text-xl font-bold"
          />
        ) : hostControls ? (
          <button
            type="button"
            onClick={startRename}
            className="flex cursor-pointer items-center gap-2 text-[22px] font-bold text-white"
          >
            {team.name} <span className="text-sm opacity-60">✎</span>
          </button>
        ) : (
          <span className="text-[22px] font-bold text-white">{team.name}</span>
        )}
        <div className="flex items-center gap-1.5">
          {canRemove && (
            <button
              type="button"
              onClick={onRemove}
              aria-label={t('flow.lobby.removeTeam')}
              className="flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-full border-2 border-white bg-white/20 text-lg font-bold text-white"
            >
              ×
            </button>
          )}
          <span className="rounded-full bg-white/25 px-3 py-px text-lg font-bold">
            {players.length}
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-2.5">
        {players.map((player) => (
          <PlayerChip
            key={player.id}
            player={player}
            youId={youId}
            seatedIds={seatedIds}
            isPicked={
              picked?.playerId === player.id ||
              (autoSelectPlayer && player.id === youId)
            }
            canPick={hostControls || player.id === youId}
            onPick={() => {
              onPickPlayer(team.id, player.id)
            }}
          />
        ))}
        {showDropTarget && (
          <button
            type="button"
            onClick={onDrop}
            className="cursor-pointer rounded-[14px] border-[3px] border-dashed border-white bg-white/20 px-3.5 py-2.5 text-left text-base font-bold text-white transition-colors hover:bg-white/35"
          >
            {t('flow.lobby.moveHere', { name: pickedPlayerName || 'player' })}
          </button>
        )}
        {players.length === 0 && (
          <div className="px-0.5 py-1 text-sm font-medium text-white/70">
            {t('flow.lobby.noPlayers')}
          </div>
        )}
      </div>
    </div>
  )
}

function PlayerChip({
  player,
  youId,
  seatedIds,
  isPicked,
  canPick,
  onPick,
}: {
  player: RosterPlayer
  youId: string | null | undefined
  seatedIds: string[]
  isPicked: boolean
  canPick: boolean
  onPick?: () => void
}) {
  const { t } = useTranslation()
  const isYou = player.id === youId
  const isOnDevice = seatedIds.includes(player.id)
  const isMoving = isPicked && player.teamId !== ''

  return (
    <button
      type="button"
      disabled={!canPick}
      onClick={canPick ? onPick : undefined}
      className={`flex w-full items-center gap-2 rounded-[14px] px-3.5 py-2.5 text-lg ${isYou ? 'font-bold' : 'font-semibold'} ${
        isPicked
          ? 'border-[3px] border-[#3d8bff] bg-[#e8f2ff] shadow-[0_0_0_2px_rgba(61,139,255,0.25)]'
          : 'border-ink border-[3px] bg-white'
      } ${canPick ? 'cursor-pointer' : 'cursor-default'} ${player.connected ? '' : 'opacity-45'}`}
    >
      <span className="flex-1 text-left">
        {player.nickname}
        {!player.connected && (
          <span className="ml-2 text-xs font-semibold opacity-55">
            {t('flow.lobby.offline')}
          </span>
        )}
      </span>
      {isPicked && isMoving ? (
        <span className="rounded-lg bg-[#3d8bff] px-2 py-0.5 text-xs font-bold text-white">
          {t('flow.lobby.moving')}
        </span>
      ) : isPicked ? (
        <span className="rounded-lg border-2 border-[#3d8bff] bg-white px-2 py-0.5 text-xs font-bold text-[#3d8bff]">
          {t('flow.lobby.selected')}
        </span>
      ) : player.isHost ? (
        <span className="border-ink bg-toy-yellow rounded-lg border-2 px-2 py-px text-[13px] font-semibold">
          {t('flow.lobby.host')}
        </span>
      ) : isYou || isOnDevice ? (
        <span className="text-[13px] font-semibold opacity-55">
          {t('flow.lobby.you')}
        </span>
      ) : null}
    </button>
  )
}

function DeviceSeatsPanel({
  players,
  seatedIds,
  hostId,
  addingPlayer,
  extraNickname,
  onExtraNicknameChange,
  onStartAdding,
  onCancelAdding,
  onAddPlayer,
  onRemovePlayer,
}: {
  players: RosterPlayer[]
  seatedIds: string[]
  hostId: string
  addingPlayer: boolean
  extraNickname: string
  onExtraNicknameChange: (value: string) => void
  onStartAdding: () => void
  onCancelAdding: () => void
  onAddPlayer: (name: string) => void
  onRemovePlayer: (playerId: string) => void
}) {
  const { t } = useTranslation()
  const multiSeat = seatedIds.length > 1
  const seatedPlayers = seatedIds
    .map((id) => players.find((player) => player.id === id))
    .filter((player): player is RosterPlayer => player !== undefined)

  return (
    <Sticker className="mb-5 p-4">
      {multiSeat && (
        <>
          <p className="mb-3 text-sm font-semibold opacity-60">
            {t('flow.lobby.onThisDevice')}
          </p>
          <ul className="mb-4 flex flex-col gap-2">
            {seatedPlayers.map((player) => (
              <li
                key={player.id}
                className="border-ink flex items-center gap-2 rounded-xl border-3 bg-white px-3.5 py-2.5"
              >
                <span className="flex-1 text-lg font-semibold">
                  {player.nickname}
                </span>
                {player.id === hostId ? (
                  <span className="border-ink bg-toy-yellow rounded-lg border-2 px-2 py-px text-[13px] font-semibold">
                    {t('flow.lobby.host')}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onRemovePlayer(player.id)
                    }}
                    aria-label={t('flow.lobby.removePlayerAria', {
                      name: player.nickname,
                    })}
                    className="border-ink flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-full border-2 bg-[#ffe8e8] text-lg font-bold text-[#c0392b]"
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {addingPlayer ? (
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm font-semibold opacity-60">
            {t('flow.lobby.addPlayerPrompt')}
          </label>
          <input
            value={extraNickname}
            onChange={(e) => {
              onExtraNicknameChange(e.target.value)
            }}
            className="border-ink rounded-xl border-3 px-3 py-2 text-lg font-semibold"
            placeholder={t('flow.nickname.placeholder')}
          />
          <ChunkyButton
            className="px-4 py-2"
            onClick={() => {
              const name = extraNickname.trim()
              if (name) {
                onAddPlayer(name)
              }
            }}
          >
            {t('flow.lobby.addPlayerConfirm')}
          </ChunkyButton>
          <button
            type="button"
            className="text-sm font-semibold underline opacity-60"
            onClick={onCancelAdding}
          >
            {t('flow.nickname.back')}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={onStartAdding}
          className="text-ink text-lg font-bold underline"
        >
          {t('flow.lobby.addPlayerOnDevice')}
        </button>
      )}
    </Sticker>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-5 p-14 text-center">
      {children}
    </section>
  )
}
