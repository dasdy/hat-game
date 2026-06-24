import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChunkyButton, Pill, Sticker } from './ui'

/**
 * The 11 Toybox screens, ported from the design export (Toybox flow). These are
 * presentational skeletons driven by local state and mock data — there is no server
 * wiring yet (ADR 0001 slice is embed/architecture only). They are the visual rail the
 * future game state will drive.
 *
 * Mock content (player names, sample entries, scores, the HATX7 code) is left inline as
 * data; only UI chrome/labels go through i18next per CLAUDE.md.
 */

// ----------------------------------------------------------------------------- Splash

export function SplashScreen() {
  const { t } = useTranslation()
  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-8 p-14 text-center">
      <div className="relative h-[166px] w-[220px] [animation:tbbob_3s_ease-in-out_infinite]">
        <div className="border-ink bg-toy-red absolute bottom-[42px] left-1/2 h-24 w-[120px] -translate-x-1/2 rounded-t-[18px] rounded-b-lg border-[5px]" />
        <div className="border-ink bg-toy-blue absolute bottom-[30px] left-1/2 h-[34px] w-[200px] -translate-x-1/2 rounded-full border-[5px]" />
        <div className="border-ink bg-toy-yellow absolute bottom-[120px] left-1/2 h-[54px] w-[54px] -translate-x-1/2 rounded-full border-[5px]" />
      </div>
      <div>
        <h1 className="text-6xl leading-none font-bold">
          {t('toybox.splash.title')}
        </h1>
        <p className="mt-2 text-xl font-medium opacity-60">
          {t('toybox.splash.tagline')}
        </p>
      </div>
      <div className="mt-1 flex items-stretch gap-6">
        <ChunkyButton className="px-9 py-6 text-2xl">
          {t('toybox.splash.createGame')}
        </ChunkyButton>
        <Sticker className="flex flex-col items-center gap-2 p-4">
          <div className="flex gap-2">
            {['H', 'A', 'T'].map((c) => (
              <div
                key={c}
                className="border-ink bg-cream flex h-12 w-[38px] items-center justify-center rounded-[10px] border-[3px] text-2xl font-bold"
              >
                {c}
              </div>
            ))}
            <div className="h-12 w-[38px] rounded-[10px] border-[3px] border-dashed border-[#b9b09a]" />
          </div>
          <div className="text-sm font-semibold opacity-55">
            {t('toybox.splash.enterCode')}
          </div>
        </Sticker>
      </div>
      <div className="mt-2 flex gap-3.5">
        <ModeCard
          n="1"
          color="bg-toy-blue"
          name={t('toybox.mode.alias')}
          hint={t('toybox.mode.aliasHint')}
        />
        <ModeCard
          n="2"
          color="bg-toy-red"
          name={t('toybox.mode.charades')}
          hint={t('toybox.mode.charadesHint')}
        />
        <ModeCard
          n="3"
          color="bg-toy-purple"
          name={t('toybox.mode.oneWordAlias')}
          hint={t('toybox.mode.oneWordAliasHint')}
        />
      </div>
    </section>
  )
}

function ModeCard({
  n,
  color,
  name,
  hint,
}: {
  n: string
  color: string
  name: string
  hint: string
}) {
  return (
    <div className="border-ink flex items-center gap-2.5 rounded-2xl border-4 bg-white px-[18px] py-3">
      <div
        className={`border-ink flex h-[34px] w-[34px] items-center justify-center rounded-full border-[3px] font-bold text-white ${color}`}
      >
        {n}
      </div>
      <div className="text-left">
        <div className="text-[15px] font-bold">{name}</div>
        <div className="text-[13px] font-medium opacity-55">{hint}</div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------------------- Lobby

interface Player {
  id: string
  name: string
  host?: boolean
  you?: boolean
}
interface Team {
  id: string
  name: string
  color: string
  players: Player[]
}

const ADD_PALETTE = ['#2ec27e', '#9b6dff', '#ff9f43', '#00b8d4', '#e056a0']

export function LobbyScreen() {
  const { t } = useTranslation()
  const [teams, setTeams] = useState<Team[]>(() => [
    {
      id: 'blue',
      name: t('toybox.team.blue'),
      color: '#3d8bff',
      players: [
        { id: 'mara', name: 'Mara', host: true },
        { id: 'theo', name: 'Theo' },
        { id: 'iris', name: 'Iris' },
      ],
    },
    {
      id: 'red',
      name: t('toybox.team.red'),
      color: '#ff5a5f',
      players: [
        { id: 'jonas', name: 'Jonas' },
        { id: 'lena', name: 'Lena', you: true },
      ],
    },
  ])
  const [picked, setPicked] = useState<{
    teamId: string
    playerId: string
  } | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [teamSeq, setTeamSeq] = useState(0)

  const addNames = [
    t('toybox.team.green'),
    t('toybox.team.purple'),
    t('toybox.team.orange'),
    t('toybox.team.teal'),
    t('toybox.team.pink'),
  ]

  const playerCount = teams.reduce((n, team) => n + team.players.length, 0)
  const pickedName =
    teams.flatMap((team) => team.players).find((p) => p.id === picked?.playerId)
      ?.name ?? ''

  function addTeam() {
    const i = teamSeq
    setTeams((ts) => [
      ...ts,
      {
        id: `t${Date.now().toString()}`,
        name: addNames[i % addNames.length],
        color: ADD_PALETTE[i % ADD_PALETTE.length],
        players: [],
      },
    ])
    setTeamSeq(i + 1)
  }
  function removeTeam(id: string) {
    setTeams((ts) => ts.filter((team) => team.id !== id))
    if (picked?.teamId === id) setPicked(null)
  }
  function renameTeam(id: string, name: string) {
    setTeams((ts) =>
      ts.map((team) => (team.id === id ? { ...team, name } : team)),
    )
  }
  function pickPlayer(teamId: string, playerId: string) {
    setPicked((p) =>
      p?.teamId === teamId && p.playerId === playerId
        ? null
        : { teamId, playerId },
    )
  }
  function dropOn(teamId: string) {
    if (!picked) return
    const { teamId: fromTeamId, playerId } = picked
    setTeams((ts) => {
      const moved = ts
        .find((team) => team.id === fromTeamId)
        ?.players.find((p) => p.id === playerId)
      if (!moved) return ts
      return ts.map((team) => {
        const players = team.players.filter((p) => p.id !== playerId)
        if (team.id === teamId) players.push(moved)
        return { ...team, players }
      })
    })
    setPicked(null)
  }

  return (
    <section className="min-h-full px-11 py-9">
      <div className="mb-5 flex items-start justify-between">
        <div>
          <h2 className="text-[34px] leading-tight font-bold">
            {t('toybox.lobby.title')}
          </h2>
          <p className="mt-0.5 text-base font-medium opacity-60">
            {picked
              ? t('toybox.lobby.hintMoving', { name: pickedName })
              : t('toybox.lobby.hintIdle')}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="border-ink flex items-center gap-2.5 rounded-2xl border-4 bg-white px-4 py-2 text-xl font-bold">
            {t('toybox.lobby.code')}{' '}
            <span className="text-toy-red tracking-wide">HATX7</span>
          </div>
          <div className="text-sm font-semibold opacity-55">
            {t('toybox.lobby.playersIn', { count: playerCount })}
          </div>
        </div>
      </div>
      <div className="flex items-start gap-5">
        <div className="flex flex-1 flex-wrap content-start gap-[18px]">
          {teams.map((team) => {
            const canRemove = teams.length > 2 && team.players.length === 0
            return (
              <div
                key={team.id}
                className="border-ink min-h-[232px] min-w-[240px] flex-[1_1_240px] rounded-[22px] border-[5px] p-4 shadow-[6px_6px_0_#1a1a2e]"
                style={{ background: team.color, maxWidth: 360 }}
              >
                <div className="mb-3.5 flex items-center justify-between gap-2 text-white">
                  {editing === team.id ? (
                    <input
                      value={team.name}
                      // Focus is user-initiated (they just clicked to rename this team),
                      // not an on-load focus grab, so the a11y concern doesn't apply here.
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
                        onClick={() => {
                          removeTeam(team.id)
                        }}
                        aria-label={t('toybox.lobby.removeTeam')}
                        className="flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-full border-2 border-white bg-white/20 text-lg font-bold text-white"
                      >
                        ×
                      </button>
                    )}
                    <span className="rounded-full bg-white/25 px-3 py-px text-lg font-bold">
                      {team.players.length}
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-2.5">
                  {team.players.map((p) => {
                    const isPicked =
                      picked?.teamId === team.id && picked.playerId === p.id
                    return (
                      <button
                        key={p.id}
                        onClick={() => {
                          pickPlayer(team.id, p.id)
                        }}
                        className={`flex w-full cursor-pointer items-center gap-2 rounded-[14px] px-3.5 py-2.5 text-lg ${p.you ? 'font-bold' : 'font-semibold'} ${isPicked ? 'border-ink bg-cream border-[3px] border-dashed' : 'border-ink border-[3px] bg-white'}`}
                      >
                        <span className="flex-1 text-left">{p.name}</span>
                        {isPicked ? (
                          <span className="bg-ink rounded-lg px-2 py-0.5 text-xs font-bold text-white">
                            {t('toybox.lobby.moving')}
                          </span>
                        ) : p.host ? (
                          <span className="border-ink bg-toy-yellow rounded-lg border-2 px-2 py-px text-[13px] font-semibold">
                            {t('toybox.lobby.host')}
                          </span>
                        ) : p.you ? (
                          <span className="text-[13px] font-semibold opacity-55">
                            {t('toybox.lobby.you')}
                          </span>
                        ) : null}
                      </button>
                    )
                  })}
                  {picked && picked.teamId !== team.id && (
                    <button
                      onClick={() => {
                        dropOn(team.id)
                      }}
                      className="cursor-pointer rounded-[14px] border-[3px] border-dashed border-white bg-white/20 px-3.5 py-2.5 text-left text-base font-bold text-white"
                    >
                      {t('toybox.lobby.moveHere', { name: pickedName })}
                    </button>
                  )}
                  {team.players.length === 0 && (
                    <div className="px-0.5 py-1 text-sm font-medium text-white/70">
                      {t('toybox.lobby.noPlayers')}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
          <button
            onClick={addTeam}
            className="text-ink flex min-h-[232px] min-w-[240px] flex-[1_1_240px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[22px] border-[5px] border-dashed border-[#b9b09a] bg-white/40"
            style={{ maxWidth: 360 }}
          >
            <span className="text-[34px] leading-none">＋</span>
            <span className="text-[17px] font-bold">
              {t('toybox.lobby.addTeam')}
            </span>
          </button>
        </div>
        <Sticker className="flex w-[290px] flex-none flex-col gap-4 p-[18px]">
          <div className="text-xl font-bold">{t('toybox.lobby.settings')}</div>
          <Stepper label={t('toybox.lobby.entriesEach')} value="5" />
          <Stepper
            label={t('toybox.lobby.turnLength')}
            value="60s"
            valueWidth="w-16"
          />
          <ChunkyButton className="mt-0.5 rounded-2xl border-4 py-3.5 text-xl">
            {t('toybox.lobby.lockStart')}
          </ChunkyButton>
        </Sticker>
      </div>
    </section>
  )
}

function Stepper({
  label,
  value,
  valueWidth = 'w-10',
}: {
  label: string
  value: string
  valueWidth?: string
}) {
  return (
    <div>
      <div className="mb-1.5 text-sm font-semibold opacity-60">{label}</div>
      <div className="flex items-center gap-3">
        <button className="border-ink bg-toy-yellow h-10 w-10 cursor-pointer rounded-xl border-[3px] text-2xl font-bold">
          –
        </button>
        <span className={`text-center text-3xl font-bold ${valueWidth}`}>
          {value}
        </span>
        <button className="border-ink bg-toy-yellow h-10 w-10 cursor-pointer rounded-xl border-[3px] text-2xl font-bold">
          +
        </button>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------------------- Entry

const SAMPLE_ENTRIES = [
  { text: 'Marie Curie', chars: 11 },
  { text: 'a rubber duck', chars: 12 },
  { text: 'The Matrix', chars: 10 },
]

export function EntryScreen() {
  const { t } = useTranslation()
  return (
    <section className="flex min-h-full flex-col items-center px-11 py-9">
      <div className="mb-5 text-center">
        <h2 className="text-[34px] font-bold">
          {t('toybox.entry.title', { count: 5 })}
        </h2>
        <p className="text-base font-medium opacity-60">
          {t('toybox.entry.subtitle')}
        </p>
      </div>
      <div className="flex w-full max-w-[900px] items-start gap-9">
        <div className="flex flex-1 flex-col gap-[11px]">
          {SAMPLE_ENTRIES.map((e) => (
            <div
              key={e.text}
              className="border-ink flex items-center gap-3 rounded-2xl border-4 bg-white px-4 py-3 shadow-[4px_4px_0_#2ec27e]"
            >
              <span className="border-ink bg-toy-green flex h-6 w-6 items-center justify-center rounded-full border-2 text-sm text-white">
                ✓
              </span>
              <span className="flex-1 text-lg font-semibold">{e.text}</span>
              <span className="text-sm opacity-40">
                {t('toybox.entry.chars', { count: e.chars })}
              </span>
            </div>
          ))}
          <div className="border-ink bg-cream flex items-center gap-3 rounded-2xl border-4 px-4 py-3 shadow-[4px_4px_0_#ffd23f]">
            <span className="border-ink flex h-6 w-6 items-center justify-center rounded-full border-2 text-sm font-bold">
              4
            </span>
            <span className="flex-1 text-lg font-semibold">
              Mount Everest
              <span className="bg-ink ml-0.5 inline-block h-[22px] w-0.5 [animation:tbpulse_1s_steps(1)_infinite] align-middle" />
            </span>
            <span className="border-ink bg-toy-yellow rounded-lg border-2 px-2 py-px text-[13px] font-bold">
              {t('toybox.entry.save')}
            </span>
          </div>
          <div className="flex items-center gap-3 rounded-2xl border-4 border-dashed border-[#b9b09a] bg-white/40 px-4 py-3">
            <span className="text-xl font-bold opacity-40">5</span>
            <span className="text-lg font-semibold opacity-40">
              {t('toybox.entry.placeholder', { n: 5 })}
            </span>
          </div>
        </div>
        <div className="flex w-60 flex-none flex-col items-center gap-3.5">
          <div className="relative h-[140px] w-[180px]">
            <div className="border-ink bg-toy-purple absolute bottom-[30px] left-1/2 h-[84px] w-[104px] -translate-x-1/2 rounded-t-2xl rounded-b-lg border-[5px]" />
            <div className="border-ink bg-toy-blue absolute bottom-5 left-1/2 h-[30px] w-[170px] -translate-x-1/2 rounded-full border-[5px]" />
            <div className="absolute top-0 left-1/2 -translate-x-1/2 [animation:tbbob_2s_ease-in-out_infinite] text-3xl">
              🎴
            </div>
          </div>
          <div className="bg-ink text-cream w-full rounded-2xl px-[22px] py-3.5 text-center">
            <div className="text-[34px] font-bold">3 / 5</div>
            <div className="text-[13px] font-medium opacity-70">
              {t('toybox.entry.yourEntriesIn')}
            </div>
          </div>
          <div className="border-ink w-full rounded-2xl border-4 bg-white px-4 py-3.5">
            <div className="mb-2 text-[13px] font-bold opacity-55">
              {t('toybox.entry.playersDone')}
            </div>
            <div className="flex items-center gap-2">
              <div className="border-ink bg-cream h-2.5 flex-1 overflow-hidden rounded-full border-2">
                <div className="bg-toy-green h-full" style={{ width: '86%' }} />
              </div>
              <span className="text-base font-bold">6/7</span>
            </div>
            <div className="mt-2 text-[13px] font-medium opacity-55">
              {t('toybox.entry.waitingOn', { name: 'Jonas' })}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

// ----------------------------------------------------------------------------- Handoff

export function HandoffScreen() {
  const { t } = useTranslation()
  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-6 p-12 text-center [background:radial-gradient(circle_at_50%_36%,#fff,#fff6e0)]">
      <Pill className="bg-toy-blue text-base text-white">
        {t('toybox.handoff.banner')}
      </Pill>
      <div className="border-ink bg-toy-red flex h-24 w-24 [animation:tbbob_3s_ease-in-out_infinite] items-center justify-center rounded-full border-[5px] text-4xl font-bold text-white shadow-[6px_6px_0_#1a1a2e]">
        M
      </div>
      <div>
        <div className="text-lg font-semibold opacity-55">
          {t('toybox.handoff.passTo')}
        </div>
        <h2 className="text-[46px] leading-tight font-bold">
          {t('toybox.handoff.youreUp', { name: 'Mara' })}
        </h2>
        <p className="mt-1 text-lg font-medium opacity-60">
          {t('toybox.handoff.describingFor')}{' '}
          <span className="text-toy-red font-bold">{t('toybox.team.red')}</span>{' '}
          {t('toybox.handoff.eyesUp')}
        </p>
      </div>
      <div className="flex gap-3.5">
        <StatCard value="6" label={t('toybox.handoff.wordsLeft')} />
        <StatCard value="60s" label={t('toybox.handoff.onClock')} />
        <StatCard
          value="9–7"
          label={t('toybox.handoff.leads', { team: t('toybox.team.red') })}
          valueClass="text-toy-red"
        />
      </div>
      <ChunkyButton className="rounded-[22px] px-14 py-5 text-[28px]">
        {t('toybox.handoff.startTurn', { name: 'Mara' })}
      </ChunkyButton>
      <div className="text-sm font-medium opacity-50">
        {t('toybox.handoff.tapWhenHolding', { name: 'Mara' })}
      </div>
    </section>
  )
}

function StatCard({
  value,
  label,
  valueClass = '',
}: {
  value: string
  label: string
  valueClass?: string
}) {
  return (
    <div className="border-ink rounded-2xl border-4 bg-white px-[22px] py-3 text-center">
      <div className={`text-[28px] font-bold ${valueClass}`}>{value}</div>
      <div className="text-[13px] font-semibold opacity-55">{label}</div>
    </div>
  )
}

// --------------------------------------------------------------------------- Describer

function TimerDial({
  size,
  seconds,
  stroke,
  offset,
}: {
  size: number
  seconds: number
  stroke: string
  offset: number
}) {
  return (
    <div
      className="relative flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90">
        <circle
          cx="50"
          cy="50"
          r="44"
          fill="none"
          stroke="#1a1a2e"
          strokeWidth="9"
          opacity="0.12"
        />
        <circle
          cx="50"
          cy="50"
          r="44"
          fill="none"
          stroke={stroke}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray="276"
          strokeDashoffset={offset}
        />
      </svg>
      <div className="text-center">
        <div
          className="leading-none font-bold"
          style={{ fontSize: size * 0.3 }}
        >
          {seconds}
        </div>
      </div>
    </div>
  )
}

export function DescriberScreen() {
  const { t } = useTranslation()
  const [penalties, setPenalties] = useState(0)
  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-5 p-9 [background:radial-gradient(circle_at_50%_32%,#fff,#fff6e0)]">
      <div className="flex items-center gap-3">
        <Pill className="bg-toy-red text-[15px] text-white">
          {t('toybox.describe.youDescribe')}
        </Pill>
        <span className="border-ink bg-toy-green rounded-full border-4 px-[18px] py-1.5 text-lg font-bold text-white">
          {t('toybox.describe.gotThisTurn', { count: 4 })}
        </span>
        {penalties > 0 && (
          <span className="border-ink bg-ink rounded-full border-4 px-[18px] py-1.5 text-lg font-bold text-white">
            {t('toybox.describe.penaltyBadge', { count: penalties })}
          </span>
        )}
      </div>
      <TimerDial size={200} seconds={42} stroke="#ff5a5f" offset={83} />
      <div className="border-ink bg-toy-yellow [animation:tbpulse_3s_ease-in-out_infinite] rounded-[28px] border-[6px] px-[70px] py-9 text-center shadow-[9px_9px_0_#1a1a2e]">
        <div className="mb-2 text-sm font-bold tracking-widest opacity-55">
          {t('toybox.describe.describeThis')}
        </div>
        <div className="text-[56px] leading-none font-bold">Marie Curie</div>
      </div>
      <p className="max-w-[540px] text-center text-[15px] font-medium opacity-55">
        {t('toybox.describe.rule')}
      </p>
      <div className="flex items-center gap-4">
        <ChunkyButton className="rounded-3xl border-[6px] px-14 py-5 text-3xl shadow-[7px_7px_0_#1a1a2e]">
          {t('toybox.describe.gotIt')}
        </ChunkyButton>
        <ChunkyButton
          variant="red-outline"
          onClick={() => {
            setPenalties((p) => p + 1)
          }}
          className="rounded-3xl border-[6px] px-8 py-5 text-2xl shadow-[7px_7px_0_#ff5a5f]"
        >
          {t('toybox.describe.penalty')}
        </ChunkyButton>
      </div>
    </section>
  )
}

// ----------------------------------------------------------------------------- Guesser

export function GuesserScreen() {
  const { t } = useTranslation()
  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-6 p-10 [background:radial-gradient(circle_at_50%_38%,#fff,#fff6e0)]">
      <Pill className="bg-toy-blue text-[17px] text-white">
        {t('toybox.guess.banner')}
      </Pill>
      <TimerDial size={280} seconds={42} stroke="#2ec27e" offset={92} />
      <div className="text-center">
        <div className="text-[28px] font-bold">
          {t('toybox.guess.describing', { name: 'Mara' })}
        </div>
        <div className="mt-1 text-[17px] font-medium opacity-55">
          {t('toybox.guess.guessingFor', {
            team: t('toybox.team.blue'),
            name: 'Mara',
          })}
        </div>
      </div>
      <div className="flex items-center gap-3.5">
        <div className="border-ink bg-toy-blue rounded-2xl border-4 px-6 py-2.5 text-[22px] font-bold text-white">
          {t('toybox.team.blue')} 7
        </div>
        <div className="text-lg font-bold opacity-40">
          {t('toybox.guess.vs')}
        </div>
        <div className="border-ink rounded-2xl border-4 bg-white px-6 py-2.5 text-[22px] font-bold opacity-60">
          {t('toybox.team.red')} 5
        </div>
      </div>
    </section>
  )
}

// ------------------------------------------------------------------------------- Recap

interface RecapWord {
  name: string
  missed?: boolean
}
const RECAP_WORDS: RecapWord[] = [
  { name: 'Marie Curie' },
  { name: 'The Matrix' },
  { name: 'a rubber duck' },
  { name: 'Sherlock Holmes' },
  { name: 'Mount Everest', missed: true },
]

export function RecapScreen() {
  const { t } = useTranslation()
  const [role, setRole] = useState<'describer' | 'players'>('describer')
  const [penalized, setPenalized] = useState<Record<number, boolean>>({})

  const penaltyCount = Object.values(penalized).filter(Boolean).length
  const turnScore = 4 - 2 * penaltyCount
  const turnScoreLabel = `${turnScore >= 0 ? '+' : ''}${turnScore.toString()}`
  const totalRed = 9 + turnScore
  const returnCount = 1 + penaltyCount

  return (
    <section className="flex min-h-full flex-col items-center px-11 py-8">
      <div className="mb-4 text-center">
        <div className="text-[15px] font-semibold opacity-55">
          {t('toybox.recap.turnOf', {
            name: 'Mara',
            team: t('toybox.team.red'),
          })}
        </div>
        <h2 className="text-[38px] font-bold">
          {t('toybox.recap.time', { score: turnScoreLabel })}
        </h2>
      </div>
      <div className="border-ink mb-4 flex overflow-hidden rounded-[14px] border-4">
        <RoleTab
          active={role === 'describer'}
          onClick={() => {
            setRole('describer')
          }}
        >
          {t('toybox.recap.tabDescriber')}
        </RoleTab>
        <RoleTab
          active={role === 'players'}
          onClick={() => {
            setRole('players')
          }}
        >
          {t('toybox.recap.tabEveryone')}
        </RoleTab>
      </div>
      <div className="flex w-full max-w-[900px] items-start gap-6">
        <div className="flex-1">
          {role === 'describer' ? (
            <Sticker className="px-5 py-[18px]">
              <div className="mb-3 text-[13px] font-bold tracking-wide opacity-55">
                {t('toybox.recap.yourWords')}
              </div>
              <div className="flex flex-col gap-2.5">
                {RECAP_WORDS.map((w, i) => {
                  if (w.missed) {
                    return (
                      <div
                        key={w.name}
                        className="border-ink/30 bg-ink/5 flex items-center gap-2.5 rounded-[14px] border-[3px] border-dashed px-3.5 py-2.5"
                      >
                        <span className="border-ink flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 bg-[#9aa0b0] text-[13px] text-white">
                          ↩
                        </span>
                        <span className="flex-1 text-left text-lg font-semibold opacity-60">
                          {w.name}
                        </span>
                        <span className="text-[13px] font-bold opacity-50">
                          {t('toybox.recap.missed')}
                        </span>
                        <span className="w-[26px] text-right text-[15px] font-bold opacity-40">
                          0
                        </span>
                      </div>
                    )
                  }
                  const isPen = penalized[i] ?? false
                  return (
                    <div
                      key={w.name}
                      className={`flex items-center gap-2.5 rounded-[14px] px-3.5 py-2.5 ${isPen ? 'border-toy-red bg-toy-red/10 border-[3px] border-dashed' : 'border-ink bg-cream border-[3px]'}`}
                    >
                      <span
                        className={`border-ink flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 text-[13px] text-white ${isPen ? 'bg-toy-red' : 'bg-toy-green'}`}
                      >
                        {isPen ? '↩' : '✓'}
                      </span>
                      <span
                        className={`flex-1 text-left text-lg font-semibold ${isPen ? 'line-through opacity-70' : ''}`}
                      >
                        {w.name}
                      </span>
                      {isPen && (
                        <span className="text-toy-red text-[13px] font-bold">
                          {t('toybox.recap.backInHat')}
                        </span>
                      )}
                      <span
                        className={`w-[26px] text-right text-[15px] font-bold ${isPen ? 'text-toy-red' : 'text-ink/45'}`}
                      >
                        {isPen ? '−1' : '+1'}
                      </span>
                      <button
                        onClick={() => {
                          setPenalized((p) => ({ ...p, [i]: !p[i] }))
                        }}
                        className={`border-ink cursor-pointer rounded-[10px] border-2 px-2.5 py-1.5 text-xs font-bold ${isPen ? 'bg-toy-red text-white' : 'text-ink bg-white'}`}
                      >
                        {isPen
                          ? t('toybox.recap.undo')
                          : t('toybox.recap.penalty')}
                      </button>
                    </div>
                  )
                })}
              </div>
            </Sticker>
          ) : (
            <Sticker className="flex min-h-[300px] flex-col items-center justify-center gap-3.5 px-6 py-8 text-center">
              <div className="border-ink bg-cream flex h-16 w-16 items-center justify-center rounded-full border-4 text-3xl">
                🔒
              </div>
              <div className="text-2xl font-bold">
                {t('toybox.recap.secretTitle')}
              </div>
              <div className="max-w-[360px] text-base font-medium opacity-60">
                {t('toybox.recap.secretBody', { name: 'Mara' })}
              </div>
              <div className="border-ink bg-toy-red rounded-2xl border-4 px-[22px] py-2.5 text-xl font-bold text-white">
                {t('toybox.recap.teamScored', {
                  team: t('toybox.team.red'),
                  score: turnScoreLabel,
                })}
              </div>
            </Sticker>
          )}
        </div>
        <div className="flex w-[258px] flex-none flex-col gap-3.5">
          <div className="border-ink bg-toy-red rounded-[22px] border-[5px] p-[18px] text-center text-white shadow-[6px_6px_0_#1a1a2e]">
            <div className="text-sm font-bold opacity-85">
              {t('toybox.recap.runningScore')}
            </div>
            <div className="mt-2 flex items-baseline justify-center gap-[18px]">
              <div>
                <div className="text-[40px] font-bold">{totalRed}</div>
                <div className="text-sm font-semibold opacity-85">
                  {t('toybox.team.red')}
                </div>
              </div>
              <div className="text-[22px] font-bold opacity-60">–</div>
              <div>
                <div className="text-[40px] font-bold">7</div>
                <div className="text-sm font-semibold opacity-85">
                  {t('toybox.team.blue')}
                </div>
              </div>
            </div>
          </div>
          <div className="border-ink rounded-[18px] border-4 bg-white p-4 text-center text-base font-semibold opacity-60">
            {t('toybox.recap.wordsBack', { count: returnCount })}
          </div>
          <ChunkyButton variant="yellow" className="rounded-[20px] py-4">
            {t('toybox.recap.nextTurn', { name: 'Theo' })}
          </ChunkyButton>
        </div>
      </div>
    </section>
  )
}

function RoleTab({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`cursor-pointer px-[22px] py-2.5 text-[15px] font-bold ${active ? 'bg-ink text-cream' : 'text-ink bg-white'}`}
    >
      {children}
    </button>
  )
}

// ---------------------------------------------------------------------------- Scribble

export function ScribbleScreen() {
  const { t } = useTranslation()
  return (
    <section className="flex h-full flex-col gap-4 px-10 py-6">
      <div className="flex items-center justify-between">
        <Pill className="bg-toy-purple text-[17px] text-white">
          {t('toybox.scribble.banner')}
        </Pill>
        <div className="bg-ink text-cream rounded-full px-5 py-2 text-[22px] font-bold">
          ⏱ 42s
        </div>
        <div className="border-ink rounded-full border-4 bg-white px-5 py-2 text-[17px] font-bold">
          {t('toybox.scribble.drawIt')}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 gap-[18px]">
        <Sticker className="relative flex flex-1 items-center justify-center [background-image:repeating-linear-gradient(45deg,#faf6ea_0_14px,#fff_14px_28px)]">
          <div className="text-center opacity-50">
            <div className="text-[46px]">✏️</div>
            <div className="mt-2 font-mono text-[15px] font-semibold">
              {t('toybox.scribble.canvasPlaceholder')}
            </div>
          </div>
        </Sticker>
        <div className="flex w-52 flex-none flex-col gap-3">
          <div className="border-ink bg-toy-yellow rounded-2xl border-4 p-3.5 text-center">
            <div className="text-[13px] font-bold opacity-55">
              {t('toybox.scribble.youDraw')}
            </div>
            <div className="text-[26px] font-bold">Marie Curie</div>
          </div>
          <div className="border-ink rounded-2xl border-4 bg-white p-3">
            <div className="mb-2 text-xs font-bold opacity-55">
              {t('toybox.scribble.brush')}
            </div>
            <div className="flex flex-wrap gap-2">
              {['#1a1a2e', '#ff5a5f', '#3d8bff', '#2ec27e'].map((c) => (
                <div
                  key={c}
                  className="border-ink h-8 w-8 rounded-full border-[3px]"
                  style={{ background: c }}
                />
              ))}
            </div>
          </div>
          <button className="border-ink bg-cream cursor-pointer rounded-2xl border-4 p-2.5 text-base font-bold">
            {t('toybox.scribble.undo')}
          </button>
          <ChunkyButton className="mt-auto rounded-2xl border-4 py-3.5">
            {t('toybox.scribble.gotIt')}
          </ChunkyButton>
        </div>
      </div>
    </section>
  )
}

// --------------------------------------------------------------------------- Round score

export function RoundScoreScreen() {
  const { t } = useTranslation()
  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-6 p-10 text-center">
      <div>
        <div className="text-[17px] font-semibold opacity-50">
          {t('toybox.round.complete')}
        </div>
        <h2 className="text-[42px] font-bold">{t('toybox.round.heading')}</h2>
      </div>
      <div className="flex items-end gap-[22px]">
        <ScoreColumn
          team={t('toybox.team.blue')}
          color="#3d8bff"
          score="12"
          height={200}
          players={['Mara 5', 'Theo 4', 'Iris 3']}
        />
        <ScoreColumn
          team={t('toybox.team.red')}
          color="#ff5a5f"
          score="9"
          height={152}
          players={['Jonas 5', 'Lena 4']}
        />
      </div>
      <div className="border-ink bg-cream rounded-2xl border-4 px-6 py-2.5 text-base font-semibold">
        {t('toybox.round.allBack')}
      </div>
      <ChunkyButton variant="yellow" className="px-11 py-4 text-2xl">
        {t('toybox.round.startCharades')}
      </ChunkyButton>
    </section>
  )
}

function ScoreColumn({
  team,
  color,
  score,
  height,
  players,
}: {
  team: string
  color: string
  score: string
  height: number
  players: string[]
}) {
  return (
    <div className="flex flex-col items-center gap-2.5">
      <div className="flex gap-1.5">
        {players.map((p) => (
          <div
            key={p}
            className="border-ink rounded-lg border-2 bg-white px-2 py-0.5 text-[13px] font-semibold"
          >
            {p}
          </div>
        ))}
      </div>
      <div
        className="border-ink flex w-[130px] items-start justify-center rounded-[18px] border-[5px] pt-4 text-5xl font-bold text-white shadow-[5px_5px_0_#1a1a2e]"
        style={{ background: color, height }}
      >
        {score}
      </div>
      <div className="text-[22px] font-bold">{team}</div>
    </div>
  )
}

// ------------------------------------------------------------------------------- Final

export function FinalScreen() {
  const { t } = useTranslation()
  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-5 p-10 text-center">
      <div className="[animation:tbbob_2.4s_ease-in-out_infinite] text-[52px]">
        🏆
      </div>
      <h2 className="text-[44px] leading-none font-bold">
        {t('toybox.final.wins', { team: t('toybox.team.blue') })}
      </h2>
      <div className="flex items-end gap-[18px]">
        <FinalColumn
          team={t('toybox.team.blue')}
          color="#3d8bff"
          total="34"
          height={218}
          breakdown="12 · 11 · 11"
        />
        <FinalColumn
          team={t('toybox.team.red')}
          color="#ff5a5f"
          total="28"
          height={170}
          breakdown="9 · 10 · 9"
        />
      </div>
      <div className="border-ink flex items-center gap-3 rounded-2xl border-4 bg-white px-[18px] py-2.5">
        <span className="text-[26px]">⭐</span>
        <div className="text-left">
          <div className="text-[13px] font-semibold opacity-55">
            {t('toybox.final.mvpLabel')}
          </div>
          <div className="text-lg font-bold">
            {t('toybox.final.mvp', { name: 'Mara', count: 14 })}
          </div>
        </div>
      </div>
      <div className="mt-0.5 flex gap-3.5">
        <ChunkyButton className="rounded-2xl border-4 px-8 py-3.5 shadow-[5px_5px_0_#1a1a2e]">
          {t('toybox.final.playAgain')}
        </ChunkyButton>
        <ChunkyButton
          variant="white"
          className="rounded-2xl border-4 px-8 py-3.5 shadow-[5px_5px_0_#1a1a2e]"
        >
          {t('toybox.final.home')}
        </ChunkyButton>
      </div>
    </section>
  )
}

function FinalColumn({
  team,
  color,
  total,
  height,
  breakdown,
}: {
  team: string
  color: string
  total: string
  height: number
  breakdown: string
}) {
  return (
    <div className="flex flex-col items-center gap-2">
      <div
        className="border-ink flex w-[150px] flex-col items-center justify-center rounded-[20px] border-[6px] text-white shadow-[7px_7px_0_#1a1a2e]"
        style={{ background: color, height }}
      >
        <div className="text-[54px] font-bold">{total}</div>
        <div className="text-lg font-semibold opacity-85">{team}</div>
      </div>
      <div className="text-[13px] font-semibold opacity-55">{breakdown}</div>
    </div>
  )
}

// --------------------------------------------------------------------------- Reconnect

export function ReconnectScreen() {
  const { t } = useTranslation()
  return (
    <section className="bg-ink/[0.04] flex h-full flex-col items-center justify-center gap-6 p-10 text-center">
      <div className="border-ink/15 border-t-toy-red h-[90px] w-[90px] [animation:tbspin_1s_linear_infinite] rounded-full border-8" />
      <div>
        <h2 className="text-[38px] font-bold">{t('toybox.reconnect.title')}</h2>
        <p className="mt-1.5 text-lg font-medium opacity-60">
          {t('toybox.reconnect.body')}
        </p>
      </div>
      <Sticker className="px-[26px] py-3.5 text-[17px] font-semibold">
        {t('toybox.reconnect.seatHeldPre')}{' '}
        <span className="text-toy-red">HATX7</span>{' '}
        {t('toybox.reconnect.seatHeldPost', { team: t('toybox.team.blue') })}
      </Sticker>
      <div className="text-sm font-medium opacity-50">
        {t('toybox.reconnect.noPoints')}
      </div>
    </section>
  )
}
