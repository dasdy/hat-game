import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import Centered from '../components/Centered'
import TimerDial from '../components/TimerDial'
import { ChunkyButton, Pill, Sticker } from '../toybox/ui'
import type { CanvasView, GameView } from './connection'
import DrawingBoard from './DrawingBoard'
import HandoffSplash from './HandoffSplash'
import type { StrokeTrafficSnapshot } from '../drawing/strokeTraffic'
import type { GameActions } from './useGame'
import type { TurnWire } from './protocol'

interface PlayViewProps {
  view: GameView
  actions: GameActions
  canvas: CanvasView
  strokeTraffic: StrokeTrafficSnapshot
  onLeave: () => void
}

const PLAY_GRADIENT =
  '[background:radial-gradient(circle_at_50%_32%,#fff,#fff6e0)]'

// roundRuleKeys maps a Round number to its i18n rule label (Alias → Charades → one-word Alias).
// Rules are honor-system: the banner shows the active rule but nothing is mechanically enforced.
const roundRuleKeys: Record<number, string> = {
  1: 'flow.play.ruleAlias',
  2: 'flow.play.ruleCharades',
  3: 'flow.play.ruleOneWord',
}

/** computeRemaining returns whole seconds left until the server-owned deadline (never negative). */
function computeRemaining(deadline: number | undefined): number {
  if (deadline == null) {
    return 0
  }
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
}

/**
 * useCountdown renders the countdown to a server-owned deadline. The server is the timer
 * authority (ADR 0002); this only re-derives the remaining seconds locally so the display ticks,
 * and stays consistent across clients because every client counts down to the same timestamp.
 */
function useCountdown(deadline: number | undefined): number {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (deadline == null) {
      return
    }
    const id = window.setInterval(() => {
      setTick((tick) => tick + 1)
    }, 250)
    return () => {
      window.clearInterval(id)
    }
  }, [deadline])
  return computeRemaining(deadline)
}

function ruleKeyForView(view: GameView): string {
  return view.round === 2 && view.round2Mode === 'drawing'
    ? 'flow.play.ruleDrawing'
    : (roundRuleKeys[view.round] ?? roundRuleKeys[1])
}

function roundLabel(view: GameView, t: TFunction): string {
  const ruleKey = ruleKeyForView(view)
  return `${t('flow.play.roundBanner', { round: view.round })} · ${t(ruleKey)}`
}

/**
 * PlayView renders the play loop: one Turn at a time, plus the between-Rounds scoreboard
 * intermission (issue 06). The server drives the Turn and the Round clock; this view only renders
 * the role-scoped state — the Describer sees the in-hand Entry and "Got it", guessers and watchers
 * see the countdown and who is describing — never the Entry (ADR 0002).
 */
export default function PlayView({
  view,
  actions,
  canvas,
  strokeTraffic,
  onLeave,
}: PlayViewProps) {
  const { t } = useTranslation()
  const turn = view.turn
  const remaining = useCountdown(
    turn?.phase === 'inProgress' ? turn.deadline : undefined,
  )

  if (view.intermissionDeadline != null) {
    return <Intermission view={view} deadline={view.intermissionDeadline} />
  }

  if (!turn) {
    return (
      <Centered>
        <p className="text-xl font-bold">{t('flow.play.loading')}</p>
      </Centered>
    )
  }

  const youId = view.youId
  const isDescriber = turn.describerId === youId
  const describerName =
    view.players.find((player) => player.id === turn.describerId)?.nickname ??
    ''
  const ruleKey = ruleKeyForView(view)
  const seatedIds = view.seatedPlayerIds
  const describerOnDevice =
    seatedIds.length > 1 && seatedIds.includes(turn.describerId)
  const needsDescriberHandoff =
    describerOnDevice &&
    turn.phase === 'awaitingStart' &&
    !isDescriber &&
    view.hatSize > 0

  if (needsDescriberHandoff) {
    return (
      <HandoffSplash
        playerName={describerName}
        context={roundLabel(view, t)}
        actionLabel={t('flow.play.startTurn')}
        onConfirm={() => {
          actions.activatePlayer(turn.describerId)
        }}
      />
    )
  }

  const isFFA = view.playFormat === 'freeForAll'
  const me = view.players.find((player) => player.id === youId)
  const youName = me?.nickname ?? ''
  const myTeamId = me?.teamId ?? ''
  const onActiveTeam = myTeamId !== '' && myTeamId === turn.teamId
  const isGuesser = isFFA ? !isDescriber : onActiveTeam && !isDescriber
  const activeTeam = view.teams.find((team) => team.id === turn.teamId)
  const isDrawing =
    view.round2Mode === 'drawing' &&
    view.round === 2 &&
    turn.phase === 'inProgress'

  if (turn.phase === 'awaitingStart') {
    return (
      <section className="flex min-h-full flex-col items-center gap-6 px-8 py-9">
        <div className="flex flex-col items-center gap-2 text-center">
          <Pill className="bg-toy-yellow text-ink">{roundLabel(view, t)}</Pill>
          <p className="text-sm font-medium opacity-60">
            {t(`${ruleKey}Hint`)}
          </p>
        </div>
        <Scoreboard view={view} />
        <div className="flex w-full max-w-md flex-col items-center gap-4">
          <AwaitingStart
            isDescriber={isDescriber}
            describerName={describerName}
            teamName={activeTeam?.name ?? ''}
            isFFA={isFFA}
            hatEmpty={view.hatSize === 0}
            onStart={actions.startTurn}
          />
        </div>
        <LeaveButton onLeave={onLeave} />
      </section>
    )
  }

  if (isDrawing) {
    return (
      <DrawingPlayLayout
        view={view}
        canvas={canvas}
        actions={actions}
        strokeTraffic={strokeTraffic}
        isDescriber={isDescriber}
        isGuesser={isGuesser}
        isFFA={isFFA}
        youName={youName}
        describerName={describerName}
        teamName={activeTeam?.name ?? ''}
        remaining={remaining}
        ruleKey={ruleKey}
        onLeave={onLeave}
      />
    )
  }

  if (isDescriber) {
    return (
      <DescriberPlayLayout
        youName={youName}
        teamName={activeTeam?.name ?? ''}
        isFFA={isFFA}
        remaining={remaining}
        totalSeconds={view.turnDurationSec}
        entryText={turn.entry?.text ?? ''}
        ruleHint={t(`${ruleKey}Hint`)}
        guessers={view.players.filter((player) => player.id !== youId)}
        penaltyCount={view.turnPenaltyCount ?? 0}
        onGotIt={() => {
          actions.gotIt()
        }}
        onCredit={(guesserId) => {
          actions.gotIt(guesserId)
        }}
        onPenalty={() => {
          actions.penalty()
        }}
        onLeave={onLeave}
      />
    )
  }

  return (
    <GuesserPlayLayout
      view={view}
      turn={turn}
      youName={youName}
      describerName={describerName}
      teamName={activeTeam?.name ?? ''}
      isFFA={isFFA}
      isGuesser={isGuesser}
      remaining={remaining}
      roundLabel={roundLabel(view, t)}
      onLeave={onLeave}
    />
  )
}

function PenaltyBadge({ count }: { count: number }) {
  const { t } = useTranslation()
  if (count <= 0) {
    return null
  }
  return (
    <span className="border-ink bg-ink rounded-full border-4 px-[18px] py-1.5 text-lg font-bold text-white">
      {t('flow.play.penaltyBadge', { count })}
    </span>
  )
}

function DescriberActionRow({
  gotItLabel,
  onGotIt,
  onPenalty,
}: {
  gotItLabel: string
  onGotIt: () => void
  onPenalty: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex flex-wrap items-center justify-center gap-4">
        <ChunkyButton
          className="rounded-3xl border-[6px] px-14 py-5 text-3xl shadow-[7px_7px_0_#1a1a2e]"
          onClick={onGotIt}
        >
          {gotItLabel}
        </ChunkyButton>
        <ChunkyButton
          variant="red-outline"
          onClick={onPenalty}
          className="rounded-3xl border-[6px] px-8 py-5 text-2xl shadow-[7px_7px_0_#ff5a5f]"
        >
          {t('flow.play.penalty')}
        </ChunkyButton>
      </div>
      <p className="max-w-[540px] text-center text-sm font-medium opacity-55">
        {t('flow.play.penaltyHint')}
      </p>
    </div>
  )
}

function DescriberPlayLayout({
  youName,
  teamName,
  isFFA,
  remaining,
  totalSeconds,
  entryText,
  ruleHint,
  guessers,
  penaltyCount,
  onGotIt,
  onCredit,
  onPenalty,
  onLeave,
}: {
  youName: string
  teamName: string
  isFFA: boolean
  remaining: number
  totalSeconds: number
  entryText: string
  ruleHint: string
  guessers: { id: string; nickname: string }[]
  penaltyCount: number
  onGotIt: () => void
  onCredit: (guesserId: string) => void
  onPenalty: () => void
  onLeave: () => void
}) {
  const { t } = useTranslation()
  const roleLabel = youName
    ? t('flow.play.youDescribeNamed', { name: youName })
    : isFFA
      ? t('flow.play.youDescribeFFA')
      : t('flow.play.youDescribeFor', { team: teamName })

  return (
    <section
      className={`flex min-h-full flex-col items-center justify-center gap-5 p-9 ${PLAY_GRADIENT}`}
    >
      <div className="flex items-center gap-3">
        <Pill className="bg-toy-red text-[15px] text-white">{roleLabel}</Pill>
        <PenaltyBadge count={penaltyCount} />
      </div>
      <TimerDial
        size={200}
        seconds={remaining}
        stroke="#ff5a5f"
        totalSeconds={totalSeconds}
      />
      <div className="border-ink bg-toy-yellow [animation:tbpulse_3s_ease-in-out_infinite] rounded-[28px] border-[6px] px-[70px] py-9 text-center shadow-[9px_9px_0_#1a1a2e]">
        <div className="mb-2 text-sm font-bold tracking-widest opacity-55">
          {t('flow.play.describeThis')}
        </div>
        <div className="text-[56px] leading-none font-bold break-words">
          {entryText}
        </div>
      </div>
      <p className="max-w-[540px] text-center text-[15px] font-medium opacity-55">
        {ruleHint}
      </p>
      {isFFA ? (
        <FFADescriberActions
          guessers={guessers}
          onCredit={onCredit}
          onPenalty={onPenalty}
        />
      ) : (
        <DescriberActionRow
          gotItLabel={t('flow.play.gotIt')}
          onGotIt={onGotIt}
          onPenalty={onPenalty}
        />
      )}
      <LeaveButton onLeave={onLeave} />
    </section>
  )
}

function GuesserPlayLayout({
  view,
  turn,
  youName,
  describerName,
  teamName,
  isFFA,
  isGuesser,
  remaining,
  roundLabel: banner,
  onLeave,
}: {
  view: GameView
  turn: TurnWire
  youName: string
  describerName: string
  teamName: string
  isFFA: boolean
  isGuesser: boolean
  remaining: number
  roundLabel: string
  onLeave: () => void
}) {
  const { t } = useTranslation()
  const opponent = view.teams.find((team) => team.id !== turn.teamId)
  const activeTeam = activeTeamForTurn(view, turn)

  const headline = youName
    ? t('flow.play.guesserTitleNamed', { name: youName })
    : t('flow.play.describing', { name: describerName })

  let subline: string
  if (isFFA && isGuesser) {
    subline = t('flow.play.guessingFFANamed', { describer: describerName })
  } else if (isGuesser) {
    subline = t('flow.play.guessingForNamed', {
      team: teamName,
      describer: describerName,
    })
  } else if (youName) {
    subline = t('flow.play.watcherNamed', { name: youName, team: teamName })
  } else {
    subline = t('flow.play.youWatch', { team: teamName })
  }

  return (
    <section
      className={`flex min-h-full flex-col items-center justify-center gap-6 p-10 ${PLAY_GRADIENT}`}
    >
      <Pill className="bg-toy-blue text-[17px] text-white">{banner}</Pill>
      <TimerDial
        size={280}
        seconds={remaining}
        stroke="#2ec27e"
        totalSeconds={view.turnDurationSec}
      />
      <div className="text-center">
        <div className="text-[28px] font-bold">{headline}</div>
        <div className="mt-1 text-[17px] font-medium opacity-55">{subline}</div>
      </div>
      {isFFA ? (
        <FFAScoreRow view={view} />
      ) : isGuesser && opponent && activeTeam ? (
        <TeamVsRow
          activeTeam={activeTeam}
          opponent={opponent}
          scores={view.scores}
        />
      ) : null}
      <LeaveButton onLeave={onLeave} />
    </section>
  )
}

function DrawingPlayLayout({
  view,
  canvas,
  actions,
  strokeTraffic,
  isDescriber,
  isGuesser,
  isFFA,
  youName,
  describerName,
  teamName,
  remaining,
  ruleKey,
  onLeave,
}: {
  view: GameView
  canvas: CanvasView
  actions: GameActions
  strokeTraffic: StrokeTrafficSnapshot
  isDescriber: boolean
  isGuesser: boolean
  isFFA: boolean
  youName: string
  describerName: string
  teamName: string
  remaining: number
  ruleKey: string
  onLeave: () => void
}) {
  const { t } = useTranslation()
  const banner = roundLabel(view, t)
  const turn = view.turn
  const activeTeam = turn
    ? view.teams.find((team) => team.id === turn.teamId)
    : undefined
  const opponent = turn
    ? view.teams.find((team) => team.id !== turn.teamId)
    : undefined
  const entryText = turn?.entry?.text ?? ''
  const timerStroke = isDescriber ? '#ff5a5f' : '#2ec27e'

  // The drawing turn is a two-pane workspace on desktop (status rail + canvas hero) and a
  // canvas-first stack on mobile, so the timer and the canvas are always visible together.
  // A single DrawingBoard instance is reflowed via a CSS grid (desktop) / flex column (mobile)
  // rather than duplicated, which keeps the live canvas state intact.
  const roleHeader = isDescriber ? (
    <div className="flex items-center gap-3">
      <Pill className="bg-toy-red text-[15px] text-white">
        {youName
          ? t('flow.play.youDescribeNamed', { name: youName })
          : t('flow.play.youDescribeFFA')}
      </Pill>
      <PenaltyBadge count={view.turnPenaltyCount ?? 0} />
    </div>
  ) : (
    <Pill className="bg-toy-blue text-center text-[15px] text-white lg:text-[17px]">
      {banner}
    </Pill>
  )

  const focusPanel = isDescriber ? (
    entryText ? (
      <div className="border-ink bg-toy-yellow w-full min-w-0 flex-1 [animation:tbpulse_3s_ease-in-out_infinite] rounded-[24px] border-[6px] px-5 py-3 text-center shadow-[7px_7px_0_#1a1a2e] lg:flex-none lg:px-6 lg:py-4">
        <div className="mb-1 text-xs font-bold tracking-widest opacity-55">
          {t('flow.play.describeThis')}
        </div>
        <div className="text-2xl leading-tight font-bold break-words lg:text-3xl">
          {entryText}
        </div>
      </div>
    ) : null
  ) : (
    <div className="min-w-0 flex-1 text-center lg:flex-none">
      <div className="text-xl font-bold lg:text-2xl">
        {youName
          ? t('flow.play.guesserTitleNamed', { name: youName })
          : t('flow.play.describing', { name: describerName })}
      </div>
      <div className="mt-1 text-sm font-medium opacity-55 lg:text-base">
        {isFFA && isGuesser
          ? t('flow.play.guessingFFANamed', { describer: describerName })
          : isGuesser
            ? t('flow.play.guessingForNamed', {
                team: teamName,
                describer: describerName,
              })
            : youName
              ? t('flow.play.watcherNamed', { name: youName, team: teamName })
              : t('flow.play.youWatch', { team: teamName })}
      </div>
    </div>
  )

  const lowerBlock = isDescriber ? (
    <>
      {isFFA ? (
        <FFADescriberActions
          guessers={view.players.filter((player) => player.id !== view.youId)}
          onCredit={(guesserId) => {
            actions.gotIt(guesserId)
          }}
          onPenalty={() => {
            actions.penalty()
          }}
        />
      ) : (
        <DescriberActionRow
          gotItLabel={t('flow.play.gotIt')}
          onGotIt={() => {
            actions.gotIt()
          }}
          onPenalty={() => {
            actions.penalty()
          }}
        />
      )}
      <p className="max-w-md text-center text-sm font-medium opacity-55">
        {t(`${ruleKey}Hint`)}
      </p>
    </>
  ) : isFFA ? (
    <FFAScoreRow view={view} />
  ) : isGuesser && opponent && activeTeam ? (
    <TeamVsRow
      activeTeam={activeTeam}
      opponent={opponent}
      scores={view.scores}
    />
  ) : null

  return (
    <section
      className={`flex min-h-full flex-col gap-4 px-4 py-4 lg:grid lg:h-full lg:grid-cols-[320px_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)] lg:gap-x-8 lg:gap-y-4 lg:overflow-hidden lg:px-8 lg:py-6 ${PLAY_GRADIENT}`}
    >
      <div className="flex shrink-0 flex-col items-center gap-3 lg:col-start-1 lg:row-start-1 lg:gap-4">
        {roleHeader}
        <div className="flex w-full items-center justify-center gap-4 lg:flex-col lg:gap-4">
          <div className="shrink-0 lg:hidden">
            <TimerDial
              size={96}
              seconds={remaining}
              stroke={timerStroke}
              totalSeconds={view.turnDurationSec}
            />
          </div>
          <div className="hidden shrink-0 lg:block">
            <TimerDial
              size={150}
              seconds={remaining}
              stroke={timerStroke}
              totalSeconds={view.turnDurationSec}
            />
          </div>
          {focusPanel}
        </div>
      </div>

      <div className="flex flex-col lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:min-h-0">
        <DrawingBoard
          fill
          isDescriber={isDescriber}
          strokes={canvas.strokes}
          liveStroke={canvas.liveStroke}
          strokeTraffic={strokeTraffic}
          clearNonce={canvas.clearNonce}
          onStrokeStart={actions.strokeStart}
          onStrokePoints={actions.strokePoints}
          onStrokeEnd={actions.strokeEnd}
          onFill={actions.strokeFill}
          onUndo={actions.strokeUndo}
          onClear={actions.strokeClear}
          onRawSample={
            import.meta.env.DEV ? actions.recordStrokeBaselineSample : undefined
          }
        />
      </div>

      <div className="flex shrink-0 flex-col items-center gap-4 lg:col-start-1 lg:row-start-2 lg:justify-center">
        {lowerBlock}
        <LeaveButton onLeave={onLeave} />
      </div>
    </section>
  )
}

function activeTeamForTurn(view: GameView, turn: TurnWire) {
  return view.teams.find((team) => team.id === turn.teamId)
}

function TeamVsRow({
  activeTeam,
  opponent,
  scores,
}: {
  activeTeam: { id: string; name: string }
  opponent: { id: string; name: string }
  scores: Record<string, number>
}) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center gap-3.5">
      <div className="border-ink bg-toy-blue rounded-2xl border-4 px-6 py-2.5 text-[22px] font-bold text-white">
        {activeTeam.name} {scores[activeTeam.id] ?? 0}
      </div>
      <div className="text-lg font-bold opacity-40">{t('flow.play.vs')}</div>
      <div className="border-ink rounded-2xl border-4 bg-white px-6 py-2.5 text-[22px] font-bold opacity-60">
        {opponent.name} {scores[opponent.id] ?? 0}
      </div>
    </div>
  )
}

function FFAScoreRow({ view }: { view: GameView }) {
  const units = [...view.players]
    .sort((a, b) => (view.scores[b.id] ?? 0) - (view.scores[a.id] ?? 0))
    .map((player) => ({
      id: player.id,
      name: player.nickname,
      active: player.id === view.turn?.describerId,
    }))
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      {units.map((unit) => (
        <Sticker
          key={unit.id}
          className={`px-4 py-2 ${unit.active ? 'ring-toy-green ring-4' : ''}`}
        >
          <span className="mr-2 text-base font-bold">{unit.name}</span>
          <span className="text-xl font-bold tabular-nums">
            {view.scores[unit.id] ?? 0}
          </span>
        </Sticker>
      ))}
    </div>
  )
}

function FFADescriberActions({
  guessers,
  onCredit,
  onPenalty,
}: {
  guessers: { id: string; nickname: string }[]
  onCredit: (guesserId: string) => void
  onPenalty: () => void
}) {
  const { t } = useTranslation()
  if (guessers.length <= 1) {
    return (
      <DescriberActionRow
        gotItLabel={t('flow.play.gotIt')}
        onGotIt={() => {
          if (guessers[0]) {
            onCredit(guessers[0].id)
          }
        }}
        onPenalty={onPenalty}
      />
    )
  }
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <p className="text-center text-sm font-semibold opacity-60">
        {t('flow.play.whoGuessed')}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {guessers.map((guesser) => (
          <ChunkyButton
            key={guesser.id}
            className="py-3 text-lg"
            onClick={() => {
              onCredit(guesser.id)
            }}
          >
            {guesser.nickname}
          </ChunkyButton>
        ))}
      </div>
      <ChunkyButton
        variant="red-outline"
        onClick={onPenalty}
        className="rounded-3xl border-[6px] px-8 py-4 text-xl shadow-[7px_7px_0_#ff5a5f]"
      >
        {t('flow.play.penalty')}
      </ChunkyButton>
      <p className="text-center text-sm font-medium opacity-55">
        {t('flow.play.penaltyHint')}
      </p>
    </div>
  )
}

function LeaveButton({ onLeave }: { onLeave: () => void }) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      onClick={onLeave}
      className="mt-2 text-base font-semibold underline opacity-60"
    >
      {t('flow.lobby.leave')}
    </button>
  )
}

function Intermission({
  view,
  deadline,
}: {
  view: GameView
  deadline: number
}) {
  const { t } = useTranslation()
  const remaining = useCountdown(deadline)
  const finishedRound = view.round
  const subtotals = view.roundScores[finishedRound - 1] ?? {}
  const rows =
    view.playFormat === 'freeForAll'
      ? [...view.players]
          .sort((a, b) => (view.scores[b.id] ?? 0) - (view.scores[a.id] ?? 0))
          .map((player) => ({ id: player.id, name: player.nickname }))
      : view.teams.map((team) => ({ id: team.id, name: team.name }))

  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-6 px-8 py-9 text-center">
      <Pill className="bg-toy-green text-ink text-lg">
        {t('flow.play.roundDone', { round: finishedRound })}
      </Pill>
      <div className="flex flex-col items-center gap-1">
        <div className="text-6xl font-bold tabular-nums">{remaining}</div>
        <div className="text-sm font-semibold opacity-55">
          {t('flow.play.nextRoundIn')}
        </div>
      </div>
      <div className="flex w-full max-w-md flex-col gap-2">
        {rows.map((row) => (
          <Sticker
            key={row.id}
            className="flex items-center justify-between px-5 py-3"
          >
            <span className="text-lg font-bold">{row.name}</span>
            <span className="text-sm font-semibold opacity-60">
              {t('flow.play.roundPoints', { count: subtotals[row.id] ?? 0 })}
            </span>
            <span className="text-2xl font-bold tabular-nums">
              {view.scores[row.id] ?? 0}
            </span>
          </Sticker>
        ))}
      </div>
    </section>
  )
}

function Scoreboard({ view }: { view: GameView }) {
  const units =
    view.playFormat === 'freeForAll'
      ? [...view.players]
          .sort((a, b) => (view.scores[b.id] ?? 0) - (view.scores[a.id] ?? 0))
          .map((player) => ({
            id: player.id,
            name: player.nickname,
            active: player.id === view.turn?.describerId,
          }))
      : view.teams.map((team) => ({
          id: team.id,
          name: team.name,
          active: team.id === view.turn?.teamId,
        }))
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      {units.map((unit) => (
        <Sticker
          key={unit.id}
          className={`px-4 py-2 ${unit.active ? 'ring-toy-green ring-4' : ''}`}
        >
          <span className="mr-2 text-base font-bold">{unit.name}</span>
          <span className="text-xl font-bold tabular-nums">
            {view.scores[unit.id] ?? 0}
          </span>
        </Sticker>
      ))}
    </div>
  )
}

function AwaitingStart({
  isDescriber,
  describerName,
  teamName,
  isFFA,
  hatEmpty,
  onStart,
}: {
  isDescriber: boolean
  describerName: string
  teamName: string
  isFFA: boolean
  hatEmpty: boolean
  onStart: () => void
}) {
  const { t } = useTranslation()
  if (hatEmpty) {
    return (
      <p className="text-center text-lg font-semibold opacity-70">
        {t('flow.play.hatEmpty')}
      </p>
    )
  }
  if (isDescriber) {
    return (
      <>
        <p className="text-center text-lg font-semibold opacity-70">
          {isFFA
            ? t('flow.play.youDescribeFFA')
            : t('flow.play.youDescribeFor', { team: teamName })}
        </p>
        <ChunkyButton className="px-10 py-4" onClick={onStart}>
          {t('flow.play.startTurn')}
        </ChunkyButton>
      </>
    )
  }
  return (
    <p className="text-center text-lg font-semibold opacity-70">
      {isFFA
        ? t('flow.play.waitingForStartFFA', { name: describerName })
        : t('flow.play.waitingForStart', {
            name: describerName,
            team: teamName,
          })}
    </p>
  )
}
