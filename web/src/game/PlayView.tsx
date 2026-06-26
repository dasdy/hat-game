import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChunkyButton, Pill, Sticker } from '../toybox/ui'
import type { GameView } from './connection'
import HandoffSplash from './HandoffSplash'
import type { GameActions } from './useGame'

interface PlayViewProps {
  view: GameView
  actions: GameActions
  onLeave: () => void
}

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
  // A bare tick forces a re-render every quarter-second; the remaining seconds are derived from
  // the server deadline during render, so state never lags the authoritative timestamp.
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

/**
 * PlayView renders the play loop: one Turn at a time, plus the between-Rounds scoreboard
 * intermission (issue 06). The server drives the Turn and the Round clock; this view only renders
 * the role-scoped state — the Describer sees the in-hand Entry and "Got it", guessers and watchers
 * see the countdown and who is describing — never the Entry (ADR 0002).
 */
export default function PlayView({ view, actions, onLeave }: PlayViewProps) {
  const { t } = useTranslation()
  const turn = view.turn
  const remaining = useCountdown(
    turn?.phase === 'inProgress' ? turn.deadline : undefined,
  )

  // Between Rounds the server holds a scoreboard intermission before auto-advancing (issue 06).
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
  const ruleKey = roundRuleKeys[view.round] ?? roundRuleKeys[1]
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
        context={`${t('flow.play.roundBanner', { round: view.round })} · ${t(ruleKey)}`}
        actionLabel={t('flow.play.startTurn')}
        onConfirm={() => {
          actions.activatePlayer(turn.describerId)
        }}
      />
    )
  }

  const isFFA = view.playFormat === 'freeForAll'
  const me = view.players.find((player) => player.id === youId)
  const myTeamId = me?.teamId ?? ''
  const onActiveTeam = myTeamId !== '' && myTeamId === turn.teamId
  // In Free-for-all there is no watcher role: everyone who is not describing is a Guesser (issue 17).
  const isGuesser = isFFA ? !isDescriber : onActiveTeam && !isDescriber

  const activeTeam = view.teams.find((team) => team.id === turn.teamId)

  return (
    <section className="flex min-h-full flex-col items-center gap-6 px-8 py-9">
      <div className="flex flex-col items-center gap-2 text-center">
        <Pill className="bg-toy-yellow text-ink">
          {t('flow.play.roundBanner', { round: view.round })} · {t(ruleKey)}
        </Pill>
        <p className="text-sm font-medium opacity-60">{t(ruleKey + 'Hint')}</p>
      </div>

      <Scoreboard view={view} />

      {turn.phase === 'inProgress' && (
        <div className="flex flex-col items-center gap-1">
          <div className="text-6xl font-bold tabular-nums">{remaining}</div>
          <div className="text-sm font-semibold opacity-55">
            {t('flow.play.secondsLeft')} ·{' '}
            {t('flow.play.wordsLeft', { count: view.hatSize })}
          </div>
        </div>
      )}

      <div className="flex w-full max-w-md flex-col items-center gap-4">
        {turn.phase === 'awaitingStart' ? (
          <AwaitingStart
            isDescriber={isDescriber}
            describerName={describerName}
            teamName={activeTeam?.name ?? ''}
            isFFA={isFFA}
            hatEmpty={view.hatSize === 0}
            onStart={actions.startTurn}
          />
        ) : isDescriber ? (
          isFFA ? (
            <FFADescriberPanel
              entryText={turn.entry?.text ?? ''}
              guessers={view.players.filter((player) => player.id !== youId)}
              onCredit={(guesserId) => {
                actions.gotIt(guesserId)
              }}
            />
          ) : (
            <DescriberPanel
              entryText={turn.entry?.text ?? ''}
              onGotIt={() => {
                actions.gotIt()
              }}
            />
          )
        ) : (
          <ObserverPanel
            describerName={describerName}
            teamName={activeTeam?.name ?? ''}
            isFFA={isFFA}
            isGuesser={isGuesser}
          />
        )}
      </div>

      <button
        type="button"
        onClick={onLeave}
        className="mt-2 text-base font-semibold underline opacity-60"
      >
        {t('flow.lobby.leave')}
      </button>
    </section>
  )
}

/**
 * Intermission renders the between-Rounds scoreboard (issue 06): the Round that just finished, a
 * countdown to the auto-advance, and each Team's subtotal for that Round alongside the running
 * total. The server clock advances the Round; this view only renders the countdown to its deadline.
 */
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
  // Free-for-all ranks Players; Teams ranks Teams. Both read from the same Score/subtotal maps.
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
  // Free-for-all scores Players, not Teams; the active unit is highlighted by Describer (issue 17).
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

// FFADescriberPanel shows the Entry and asks the Describer to credit the Guesser who got it; the
// credit is the "Got it" action (+2 Describer / +1 Guesser, issue 17). With a single eligible
// Guesser attribution defaults to them, so it collapses to one "Got it" button (no extra friction).
function FFADescriberPanel({
  entryText,
  guessers,
  onCredit,
}: {
  entryText: string
  guessers: { id: string; nickname: string }[]
  onCredit: (guesserId: string) => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <Sticker className="w-full px-6 py-8 text-center">
        <div className="mb-1 text-xs font-bold tracking-wide uppercase opacity-50">
          {t('flow.play.describeThis')}
        </div>
        <div className="text-3xl font-bold break-words">{entryText}</div>
      </Sticker>
      {guessers.length <= 1 ? (
        <ChunkyButton
          className="w-full py-4 text-2xl"
          onClick={() => {
            if (guessers[0]) {
              onCredit(guessers[0].id)
            }
          }}
        >
          {t('flow.play.gotIt')}
        </ChunkyButton>
      ) : (
        <div className="flex w-full flex-col gap-2">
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
        </div>
      )}
    </>
  )
}

function DescriberPanel({
  entryText,
  onGotIt,
}: {
  entryText: string
  onGotIt: () => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <Sticker className="w-full px-6 py-8 text-center">
        <div className="mb-1 text-xs font-bold tracking-wide uppercase opacity-50">
          {t('flow.play.describeThis')}
        </div>
        <div className="text-3xl font-bold break-words">{entryText}</div>
      </Sticker>
      <ChunkyButton className="w-full py-4 text-2xl" onClick={onGotIt}>
        {t('flow.play.gotIt')}
      </ChunkyButton>
    </>
  )
}

function ObserverPanel({
  describerName,
  teamName,
  isFFA,
  isGuesser,
}: {
  describerName: string
  teamName: string
  isFFA: boolean
  isGuesser: boolean
}) {
  const { t } = useTranslation()
  // In Free-for-all every observer is a Guesser (issue 17); only Teams has the watcher role.
  const role = isFFA
    ? t('flow.play.youGuessFFA')
    : isGuesser
      ? t('flow.play.youGuessFor', { team: teamName })
      : t('flow.play.youWatch', { team: teamName })
  return (
    <Sticker className="w-full px-6 py-8 text-center">
      <div className="text-2xl font-bold">
        {t('flow.play.describing', { name: describerName })}
      </div>
      <p className="mt-2 text-base font-medium opacity-60">{role}</p>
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
