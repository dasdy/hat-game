import { useEffect, useState } from 'react'
import PrototypeSwitcher, { readParam } from '../PrototypeSwitcher'
import {
  TurnTimersBarSlot,
  TurnTimersBelowSlot,
  usePrototypeTimers,
  VARIANTS,
} from './PerRoundTurnTimers.prototype'
import { useTranslation } from 'react-i18next'
import ConnectionBanner from '../../game/ConnectionBanner'
import FinishedView from '../../game/FinishedView'
import HandoffSplash from '../../game/HandoffSplash'
import PenaltyModeControl from '../../game/PenaltyModeControl'
import PlayFormatControl from '../../game/PlayFormatControl'
import PlayView from '../../game/PlayView'
import Round2ModeControl from '../../game/Round2ModeControl'
import SplashView from '../../game/SplashView'
import SubmissionView from '../../game/SubmissionView'
import {
  MAX_ENTRIES_PER_PLAYER,
  MIN_ENTRIES_PER_PLAYER,
  MIN_TEAMS,
} from '../../game/lobbyBounds'
import type { PenaltyMode, PlayFormat, Round2Mode } from '../../game/protocol'
import { teamColor } from '../../game/teamColors'
import { ChunkyButton, Sticker, Stepper, CloseIcon } from '../../ui/primitives'
import {
  describerView,
  drawingView,
  emptyCanvas,
  emptyStrokeTraffic,
  finishedView,
  guesserView,
  intermissionView,
  noopActions,
  recapView,
  submissionView,
} from './mockViews'

/**
 * The Toybox screens: a navigable rail of every game screen with mock data. Each screen renders the
 * *shipped* view or Play layout (from `../../game/**`) fed by the inert fixtures in `./mockViews`, so
 * the rail always reflects the real app's current layout and can't drift. The one exception is the
 * Lobby, which has no single shipped presentational component — it stays hand-authored here but is
 * built from the same shipped setting controls, so only its scaffolding is local.
 *
 * Actions are noops; Play screens carry the shipped GameInfoDrawer for free (PlayView mounts it).
 */

function noop(): void {
  // Toybox rail — callbacks are inert.
}

// ------------------------------------------------------------------------------ Splash

export function SplashScreen() {
  return (
    <SplashView
      busy={false}
      error={null}
      hasResumableGame={false}
      onCreate={noop}
      onJoin={noop}
      onPlayLocal={noop}
      onResumeLocal={noop}
      onAbandonResumableGame={noop}
    />
  )
}

// ------------------------------------------------------------------------------- Lobby

interface LobbyPlayer {
  id: string
  name: string
  host?: boolean
  you?: boolean
}
interface LobbyTeam {
  id: string
  name: string
  players: LobbyPlayer[]
}

const ADDED_TEAM_NAMES = [
  'Team Green',
  'Team Purple',
  'Team Orange',
  'Team Teal',
  'Team Pink',
]

export function LobbyScreen() {
  const { t } = useTranslation()
  const [teams, setTeams] = useState<LobbyTeam[]>(() => [
    {
      id: 't1',
      name: 'Team Blue',
      players: [
        { id: 'mara', name: 'Mara', host: true },
        { id: 'theo', name: 'Theo' },
        { id: 'iris', name: 'Iris' },
      ],
    },
    {
      id: 't2',
      name: 'Team Red',
      players: [
        { id: 'jonas', name: 'Jonas' },
        { id: 'lena', name: 'Lena', you: true },
      ],
    },
  ])
  const [bench, setBench] = useState<LobbyPlayer[]>(() => [
    { id: 'nadia', name: 'Nadia' },
  ])
  const [picked, setPicked] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [teamSeq, setTeamSeq] = useState(0)
  const [copied, setCopied] = useState(false)

  // Frozen-at-lock settings, here just local toggles so the shipped controls have somewhere to write.
  const [playFormat, setPlayFormat] = useState<PlayFormat>('teams')
  const [round2Mode, setRound2Mode] = useState<Round2Mode>('charades')
  const [penaltyMode, setPenaltyMode] = useState<PenaltyMode>('easy')
  const [entriesPerPlayer, setEntriesPerPlayer] = useState(5)
  // PROTOTYPE (issue 85): per-Round timers replace the single Turn length; see the slots below.
  const timers = usePrototypeTimers()
  const [variant, setVariant] = useState(() => readParam('variant') ?? 'A')
  const [host, setHost] = useState(() => readParam('host') !== '0')
  useEffect(() => {
    const sync = () => {
      setVariant(readParam('variant') ?? 'A')
      setHost(readParam('host') !== '0')
    }
    window.addEventListener('popstate', sync)
    return () => {
      window.removeEventListener('popstate', sync)
    }
  }, [])
  const slot = { ...timers, host, round2Mode, variant }

  const isFFA = playFormat === 'freeForAll'
  const allPlayers = [...teams.flatMap((team) => team.players), ...bench]
  const playerCount = allPlayers.length
  const pickedName = allPlayers.find((p) => p.id === picked)?.name ?? ''
  const benchPlayers = isFFA ? allPlayers : bench

  function pickPlayer(id: string) {
    setPicked((current) => (current === id ? null : id))
  }
  function moveToTeam(teamId: string) {
    if (!picked) return
    const player = allPlayers.find((p) => p.id === picked)
    if (!player) {
      setPicked(null)
      return
    }
    setBench((b) => b.filter((p) => p.id !== picked))
    setTeams((ts) =>
      ts.map((team) => {
        const players = team.players.filter((p) => p.id !== picked)
        if (team.id === teamId) players.push(player)
        return { ...team, players }
      }),
    )
    setPicked(null)
  }
  function addTeam() {
    const name = ADDED_TEAM_NAMES[teamSeq % ADDED_TEAM_NAMES.length]
    setTeams((ts) => [
      ...ts,
      { id: `t${Date.now().toString()}`, name, players: [] },
    ])
    setTeamSeq((n) => n + 1)
  }
  function removeTeam(id: string) {
    setTeams((ts) => ts.filter((team) => team.id !== id))
  }
  function renameTeam(id: string, name: string) {
    setTeams((ts) =>
      ts.map((team) => (team.id === id ? { ...team, name } : team)),
    )
  }
  function copyLink() {
    setCopied(true)
    window.setTimeout(() => {
      setCopied(false)
    }, 1500)
  }

  const hint = picked
    ? t('flow.lobby.hintMoving', { name: pickedName })
    : t('flow.lobby.hintIdle')

  return (
    <section className="min-h-full px-11 py-9">
      {/* Header (mirrors LobbyHeader) */}
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-4xl font-bold">{t('flow.lobby.title')}</h1>
          <p className="mt-1 text-base font-medium opacity-60">{hint}</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="border-ink flex items-center gap-2.5 rounded-2xl border-4 bg-white px-4 py-2 text-xl font-bold">
            {t('flow.lobby.code')}{' '}
            <span className="text-toy-red tracking-wide">HATX7</span>
          </div>
          <ChunkyButton
            variant="white"
            className="px-4 py-2 text-sm"
            onClick={copyLink}
          >
            {copied ? t('flow.lobby.linkCopied') : t('flow.lobby.copyLink')}
          </ChunkyButton>
          <div className="text-sm font-semibold opacity-55">
            {t('flow.lobby.players', { count: playerCount })}
          </div>
        </div>
      </div>

      {/* Bench (mirrors LobbyBench) */}
      <div className="mb-5 rounded-[20px] border-4 border-dashed border-[#b9b09a] bg-white/45 p-4">
        <p className="mb-3 text-[15px] font-bold">
          {isFFA ? t('flow.lobby.benchFFA') : t('flow.lobby.bench')}
          {!isFFA && (
            <span className="ml-1 font-medium opacity-55">
              {t('flow.lobby.benchHint')}
            </span>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          {benchPlayers.map((player) =>
            isFFA ? (
              <span
                key={player.id}
                className="border-ink rounded-[14px] border-3 bg-white px-3.5 py-2 text-[15px] font-semibold"
              >
                {player.name}
              </span>
            ) : (
              <button
                key={player.id}
                type="button"
                onClick={() => {
                  pickPlayer(player.id)
                }}
                className={`rounded-[14px] border-3 px-3.5 py-2 text-[15px] font-semibold ${picked === player.id ? 'border-ink bg-cream border-dashed' : 'border-ink bg-white'}`}
              >
                {player.name}
                {picked === player.id && (
                  <span className="bg-ink ml-2 rounded-lg px-2 py-0.5 text-xs font-bold text-white">
                    {t('flow.lobby.moving')}
                  </span>
                )}
              </button>
            ),
          )}
          {!isFFA && benchPlayers.length === 0 && (
            <span className="text-[15px] font-semibold opacity-55">
              {t('flow.lobby.allSeated')}
            </span>
          )}
        </div>
      </div>

      {/* Team columns (mirrors LobbyRoster) — hidden in Free-for-all */}
      {!isFFA && (
        <div className="mb-5 flex flex-wrap content-start items-start gap-[18px]">
          {teams.map((team, index) => {
            const canRemove =
              teams.length > MIN_TEAMS && team.players.length === 0
            return (
              <div
                key={team.id}
                className="border-ink min-h-[232px] min-w-[240px] flex-[1_1_240px] rounded-[22px] border-[5px] p-4 shadow-[6px_6px_0_#1a1a2e]"
                style={{ background: teamColor(index), maxWidth: 360 }}
              >
                <div className="mb-3.5 flex items-center justify-between gap-2 text-white">
                  {editing === team.id ? (
                    <input
                      value={team.name}
                      // eslint-disable-next-line jsx-a11y/no-autofocus
                      autoFocus
                      onChange={(e) => {
                        renameTeam(team.id, e.target.value)
                      }}
                      onBlur={() => {
                        setEditing(null)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') setEditing(null)
                      }}
                      className="border-ink text-ink min-w-0 flex-1 rounded-[10px] border-[3px] bg-white px-2.5 py-1 text-xl font-bold"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(team.id)
                      }}
                      className="flex cursor-pointer items-center gap-2 text-[22px] font-bold text-white"
                    >
                      {team.name} <span className="text-sm opacity-60">✎</span>
                    </button>
                  )}
                  <div className="flex items-center gap-1.5">
                    {canRemove && (
                      <button
                        type="button"
                        onClick={() => {
                          removeTeam(team.id)
                        }}
                        aria-label={t('flow.lobby.removeTeam')}
                        className="flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-full border-2 border-white bg-white/20 text-lg font-bold text-white"
                      >
                        <CloseIcon />
                      </button>
                    )}
                    <span className="rounded-full bg-white/25 px-3 py-px text-lg font-bold">
                      {team.players.length}
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-2.5">
                  {team.players.map((p) => {
                    const isPicked = picked === p.id
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          pickPlayer(p.id)
                        }}
                        className={`flex w-full cursor-pointer items-center gap-2 rounded-[14px] px-3.5 py-2.5 text-lg ${p.you ? 'font-bold' : 'font-semibold'} ${isPicked ? 'border-ink bg-cream border-[3px] border-dashed' : 'border-ink border-[3px] bg-white'}`}
                      >
                        <span className="flex-1 text-left">{p.name}</span>
                        {isPicked ? (
                          <span className="bg-ink rounded-lg px-2 py-0.5 text-xs font-bold text-white">
                            {t('flow.lobby.moving')}
                          </span>
                        ) : p.host ? (
                          <span className="border-ink bg-toy-yellow rounded-lg border-2 px-2 py-px text-[13px] font-semibold">
                            {t('flow.lobby.host')}
                          </span>
                        ) : p.you ? (
                          <span className="text-[13px] font-semibold opacity-55">
                            {t('flow.lobby.you')}
                          </span>
                        ) : null}
                      </button>
                    )
                  })}
                  {picked && !team.players.some((p) => p.id === picked) && (
                    <button
                      type="button"
                      onClick={() => {
                        moveToTeam(team.id)
                      }}
                      className="cursor-pointer rounded-[14px] border-[3px] border-dashed border-white bg-white/20 px-3.5 py-2.5 text-left text-base font-bold text-white"
                    >
                      {t('flow.lobby.moveHere', { name: pickedName })}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
          <button
            type="button"
            onClick={addTeam}
            className="text-ink flex min-h-[232px] min-w-[240px] flex-[1_1_240px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[22px] border-[5px] border-dashed border-[#b9b09a] bg-white/40"
            style={{ maxWidth: 360 }}
          >
            <span className="text-[34px] leading-none">＋</span>
            <span className="text-[17px] font-bold">
              {t('flow.lobby.addTeam')}
            </span>
          </button>
        </div>
      )}

      {/* Settings bar (mirrors LobbyHostSettings) — shipped controls */}
      <Sticker className="flex flex-wrap items-end gap-5 p-4">
        <PlayFormatControl
          playFormat={playFormat}
          hostControls={host}
          pendingFormat={null}
          onRequest={setPlayFormat}
          onConfirm={noop}
          onCancel={noop}
        />
        <Round2ModeControl
          round2Mode={round2Mode}
          hostControls={host}
          onSelect={setRound2Mode}
        />
        <PenaltyModeControl
          penaltyMode={penaltyMode}
          hostControls={host}
          onSelect={setPenaltyMode}
        />
        <Stepper
          label={t('flow.lobby.entriesEach')}
          value={String(entriesPerPlayer)}
          onDecrement={() => {
            setEntriesPerPlayer((n) => Math.max(MIN_ENTRIES_PER_PLAYER, n - 1))
          }}
          onIncrement={() => {
            setEntriesPerPlayer((n) => Math.min(MAX_ENTRIES_PER_PLAYER, n + 1))
          }}
          decrementDisabled={entriesPerPlayer <= MIN_ENTRIES_PER_PLAYER}
          incrementDisabled={entriesPerPlayer >= MAX_ENTRIES_PER_PLAYER}
        />
        <TurnTimersBarSlot {...slot} />
        <div className="flex flex-1 flex-col items-end gap-1.5">
          <ChunkyButton className="rounded-2xl border-4 py-3.5 text-xl">
            {t('flow.lobby.lockStart')}
          </ChunkyButton>
        </div>
      </Sticker>
      <TurnTimersBelowSlot {...slot} />
      <PrototypeSwitcher variants={VARIANTS} current={variant} host={host} />

      {/* Footer (mirrors LobbyFooter) */}
      <div className="mt-6 flex justify-end">
        <button
          type="button"
          className="text-base font-semibold underline opacity-60"
        >
          {t('flow.lobby.leave')}
        </button>
      </div>
    </section>
  )
}

// ------------------------------------------------------------------------------- Entry

export function EntryScreen() {
  return (
    <SubmissionView
      view={submissionView}
      actions={noopActions}
      onLeave={noop}
    />
  )
}

// ----------------------------------------------------------------------------- Handoff

export function HandoffScreen() {
  const { t } = useTranslation()
  return (
    <HandoffSplash
      playerName="Mara"
      context={`${t('flow.play.roundBanner', { round: 1 })} · ${t('flow.play.ruleAlias')}`}
      onConfirm={noop}
    />
  )
}

// --------------------------------------------------------------------------- Describer

export function DescriberScreen() {
  return (
    <PlayView
      view={describerView}
      actions={noopActions}
      canvas={emptyCanvas}
      strokeTraffic={emptyStrokeTraffic}
      onLeave={noop}
    />
  )
}

// ----------------------------------------------------------------------------- Guesser

export function GuesserScreen() {
  return (
    <PlayView
      view={guesserView}
      actions={noopActions}
      canvas={emptyCanvas}
      strokeTraffic={emptyStrokeTraffic}
      onLeave={noop}
    />
  )
}

// ------------------------------------------------------------------------------- Recap

export function RecapScreen() {
  return (
    <PlayView
      view={recapView}
      actions={noopActions}
      canvas={emptyCanvas}
      strokeTraffic={emptyStrokeTraffic}
      onLeave={noop}
    />
  )
}

// ---------------------------------------------------------------------------- Scribble

export function ScribbleScreen() {
  return (
    <PlayView
      view={drawingView}
      actions={noopActions}
      canvas={emptyCanvas}
      strokeTraffic={emptyStrokeTraffic}
      onLeave={noop}
    />
  )
}

// --------------------------------------------------------------------------- Round score

export function RoundScoreScreen() {
  return (
    <PlayView
      view={intermissionView}
      actions={noopActions}
      canvas={emptyCanvas}
      strokeTraffic={emptyStrokeTraffic}
      onLeave={noop}
    />
  )
}

// ------------------------------------------------------------------------------- Final

export function FinalScreen() {
  return <FinishedView view={finishedView} onLeave={noop} />
}

// --------------------------------------------------------------------------- Reconnect

export function ReconnectScreen() {
  // The reconnect state is a sticky top banner over the running game, not a full screen — so show
  // the shipped ConnectionBanner above a dimmed sample play screen.
  return (
    <div className="relative min-h-full">
      <ConnectionBanner joinCode="HATX7" onRetry={noop} />
      <div className="pointer-events-none opacity-50">
        <PlayView
          view={guesserView}
          actions={noopActions}
          canvas={emptyCanvas}
          strokeTraffic={emptyStrokeTraffic}
          onLeave={noop}
        />
      </div>
    </div>
  )
}
