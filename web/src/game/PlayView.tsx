import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import Centered from '../components/Centered'
import TimerDial from '../components/TimerDial'
import { ChunkyButton, Pill, Sticker } from '../toybox/ui'
import type { CanvasView, GameView } from './connection'
import DrawingBoard from './DrawingBoard'
import HandoffSplash from './HandoffSplash'
import TurnRecapView from './TurnRecapView'
import { playRoute } from './playPhase'
import { ScoreColumn } from './ScoreColumn'
import { teamColor } from './teamColors'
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
  const youId = view.youId
  const turn = view.turn
  const route = playRoute(view)
  const remaining = useCountdown(
    route === 'inProgress' ? turn?.deadline : undefined,
  )

  if (route === 'intermission') {
    const intermissionDeadline = view.intermissionDeadline
    if (intermissionDeadline == null) {
      return (
        <Centered>
          <p className="text-xl font-bold">{t('flow.play.loading')}</p>
        </Centered>
      )
    }
    return (
      <Intermission
        view={view}
        deadline={intermissionDeadline}
        onStartNextRound={actions.startNextRound}
      />
    )
  }

  if (route === 'recap' && turn) {
    const isDescriber = turn.describerId === youId
    const describerName =
      view.players.find((player) => player.id === turn.describerId)?.nickname ??
      ''
    const seatedIds = view.seatedPlayerIds
    const describerOnDevice =
      turn.describerId !== '' && seatedIds.includes(turn.describerId)
    const needsRecapHandoff =
      describerOnDevice && !isDescriber && view.turnRecap != null

    if (needsRecapHandoff) {
      return (
        <HandoffSplash
          playerName={describerName}
          context={roundLabel(view, t)}
          actionLabel={t('flow.recap.confirmHandoff')}
          onConfirm={() => {
            actions.activatePlayer(turn.describerId)
          }}
        />
      )
    }

    return (
      <TurnRecapView
        view={view}
        actions={actions}
        isDescriber={isDescriber}
        onLeave={onLeave}
      />
    )
  }

  if (route === 'loading' || !turn) {
    return (
      <Centered>
        <p className="text-xl font-bold">{t('flow.play.loading')}</p>
      </Centered>
    )
  }

  const isDescriber = turn.describerId === youId
  const describerName =
    view.players.find((player) => player.id === turn.describerId)?.nickname ??
    ''
  const ruleKey = ruleKeyForView(view)
  const seatedIds = view.seatedPlayerIds
  const describerOnDevice =
    turn.describerId !== '' && seatedIds.includes(turn.describerId)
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
    const hasInHandEntry = Boolean(turn.entry?.id)
    return (
      <DescriberPlayLayout
        youName={youName}
        teamName={activeTeam?.name ?? ''}
        isFFA={isFFA}
        remaining={remaining}
        totalSeconds={view.turnDurationSec}
        entryText={turn.entry?.text ?? ''}
        hasInHandEntry={hasInHandEntry}
        ruleHint={t(`${ruleKey}Hint`)}
        guessers={view.players.filter((player) => player.id !== youId)}
        penaltyCount={view.turnPenaltyCount ?? 0}
        hatSize={view.hatSize}
        turnScore={view.turnScore ?? 0}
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

/**
 * TurnHud surfaces the two live in-Turn figures everyone in the Turn can see: how many Entries
 * are still drawable from the Hat (view.hatSize) and the running net Score earned this Turn
 * (view.turnScore — distinct from the cumulative Scores). Shown to Describer, Guessers, and
 * Watchers across the standard and Drawing layouts.
 */
function TurnHud({
  hatSize,
  turnScore,
}: {
  hatSize: number
  turnScore: number
}) {
  const { t } = useTranslation()
  const scoreLabel =
    turnScore >= 0 ? `+${String(turnScore)}` : String(turnScore)
  return (
    <div className="flex items-center gap-2">
      <span className="border-ink rounded-full border-4 bg-white px-[18px] py-1.5 text-lg font-bold">
        {t('flow.play.hatLeft', { count: hatSize })}
      </span>
      <span className="border-ink bg-toy-green rounded-full border-4 px-[18px] py-1.5 text-lg font-bold text-white">
        {t('flow.play.turnScore', { score: scoreLabel })}
      </span>
    </div>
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
      <div className="flex items-center gap-4">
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
  hasInHandEntry,
  ruleHint,
  guessers,
  penaltyCount,
  hatSize,
  turnScore,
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
  hasInHandEntry: boolean
  ruleHint: string
  guessers: { id: string; nickname: string }[]
  penaltyCount: number
  hatSize: number
  turnScore: number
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
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Pill className="bg-toy-red text-[15px] text-white">{roleLabel}</Pill>
        <PenaltyBadge count={penaltyCount} />
        <TurnHud hatSize={hatSize} turnScore={turnScore} />
      </div>
      <TimerDial
        size={200}
        seconds={remaining}
        stroke="#ff5a5f"
        totalSeconds={totalSeconds}
      />
      {hasInHandEntry && (
        <div className="border-ink bg-toy-yellow [animation:tbpulse_3s_ease-in-out_infinite] rounded-[28px] border-[6px] px-[70px] py-9 text-center shadow-[9px_9px_0_#1a1a2e]">
          <div className="mb-2 text-sm font-bold tracking-widest opacity-55">
            {t('flow.play.describeThis')}
          </div>
          <div className="text-[56px] leading-none font-bold break-words">
            {entryText}
          </div>
        </div>
      )}
      <p className="max-w-[540px] text-center text-[15px] font-medium opacity-55">
        {ruleHint}
      </p>
      {hasInHandEntry &&
        (isFFA ? (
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
        ))}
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
      <TurnHud hatSize={view.hatSize} turnScore={view.turnScore ?? 0} />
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

  return (
    <section
      className={`flex min-h-full flex-col items-center gap-6 px-8 py-9 ${PLAY_GRADIENT}`}
    >
      {isDescriber ? (
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Pill className="bg-toy-red text-[15px] text-white">
            {youName
              ? t('flow.play.youDescribeNamed', { name: youName })
              : t('flow.play.youDescribeFFA')}
          </Pill>
          <PenaltyBadge count={view.turnPenaltyCount ?? 0} />
        </div>
      ) : (
        <Pill className="bg-toy-blue text-[17px] text-white">{banner}</Pill>
      )}
      <TurnHud hatSize={view.hatSize} turnScore={view.turnScore ?? 0} />
      <TimerDial
        size={isDescriber ? 200 : 280}
        seconds={remaining}
        stroke={isDescriber ? '#ff5a5f' : '#2ec27e'}
        totalSeconds={view.turnDurationSec}
      />
      {isDescriber && view.turn?.entry?.text && (
        <div className="border-ink bg-toy-yellow w-full max-w-xl [animation:tbpulse_3s_ease-in-out_infinite] rounded-[28px] border-[6px] px-8 py-5 text-center shadow-[9px_9px_0_#1a1a2e]">
          <div className="mb-1.5 text-sm font-bold tracking-widest opacity-55">
            {t('flow.play.describeThis')}
          </div>
          <div className="text-4xl leading-tight font-bold break-words">
            {view.turn.entry.text}
          </div>
        </div>
      )}
      {!isDescriber && (
        <div className="text-center">
          <div className="text-[28px] font-bold">
            {youName
              ? t('flow.play.guesserTitleNamed', { name: youName })
              : t('flow.play.describing', { name: describerName })}
          </div>
          <div className="mt-1 text-[17px] font-medium opacity-55">
            {isFFA && isGuesser
              ? t('flow.play.guessingFFANamed', { describer: describerName })
              : isGuesser
                ? t('flow.play.guessingForNamed', {
                    team: teamName,
                    describer: describerName,
                  })
                : youName
                  ? t('flow.play.watcherNamed', {
                      name: youName,
                      team: teamName,
                    })
                  : t('flow.play.youWatch', { team: teamName })}
          </div>
        </div>
      )}
      <DrawingBoard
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
      {isDescriber && (
        <p className="max-w-md text-center text-sm font-medium opacity-55">
          {t(`${ruleKey}Hint`)}
        </p>
      )}
      {isDescriber &&
        view.turn?.entry?.id &&
        (isFFA ? (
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
        ))}
      <LeaveButton onLeave={onLeave} />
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
  onStartNextRound,
}: {
  view: GameView
  deadline: number
  onStartNextRound: () => void
}) {
  const { t } = useTranslation()
  const remaining = useCountdown(deadline)
  const finishedRound = view.round
  const subtotals = view.roundScores[finishedRound - 1] ?? {}
  const isFFA = view.playFormat === 'freeForAll'

  const units = isFFA
    ? view.players.map((player, index) => ({
        id: player.id,
        name: player.nickname,
        color: teamColor(index),
        score: view.scores[player.id] ?? 0,
        roundScore: subtotals[player.id] ?? 0,
        chips: undefined,
      }))
    : view.teams.map((team, index) => ({
        id: team.id,
        name: team.name,
        color: teamColor(index),
        score: view.scores[team.id] ?? 0,
        roundScore: subtotals[team.id] ?? 0,
        chips: view.players
          .filter((player) => player.teamId === team.id)
          .map((player) => ({
            id: player.id,
            text: player.nickname,
          })),
      }))

  const maxRoundScore = Math.max(1, ...units.map((u) => u.roundScore))
  const maxHeight = 200

  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-6 px-8 py-9 text-center">
      <div>
        <div className="text-[17px] font-semibold opacity-50">
          {t('flow.intermission.complete', { round: finishedRound })}
        </div>
        <h2 className="text-[42px] font-bold">
          {t('flow.intermission.heading')}
        </h2>
      </div>
      <div className="flex flex-wrap items-end justify-center gap-[22px]">
        {units.map((unit) => (
          <ScoreColumn
            key={unit.id}
            label={unit.name}
            color={unit.color}
            score={unit.roundScore}
            height={Math.max(72, (unit.roundScore / maxRoundScore) * maxHeight)}
            chips={unit.chips}
          />
        ))}
      </div>
      <div className="flex flex-col items-center gap-1">
        <div className="text-4xl font-bold tabular-nums">{remaining}</div>
        <div className="text-sm font-semibold opacity-55">
          {t('flow.play.nextRoundIn')}
        </div>
      </div>
      <ChunkyButton onClick={onStartNextRound} className="px-10 py-4 text-xl">
        {t('flow.play.startNextRound')}
      </ChunkyButton>
      <div className="border-ink bg-cream rounded-2xl border-4 px-6 py-2.5 text-base font-semibold">
        {t('flow.intermission.allBack', { count: view.hatSize })}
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
