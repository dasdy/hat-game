import { useTranslation } from 'react-i18next'
import { ChunkyButton } from '../../ui/primitives'
import type { GameView } from '../gameView'
import { ScoreColumn } from '../ScoreColumn'
import { scoreUnits } from '../scoreUnits'
import { teamColor } from '../teamColors'
import HatTip from './HatTip'
import { roundLabelForRound, useCountdown } from './playUtils'

/** Bars rise one after another, left to right, in roster order. */
const RISE_STAGGER_MS = 90
const RISE_START_MS = 220

export default function IntermissionBoard({
  view,
  deadline,
  actionsDisabled = false,
  onStartNextRound,
}: {
  view: GameView
  deadline: number
  actionsDisabled?: boolean
  onStartNextRound: () => void
}) {
  const { t } = useTranslation()
  const remaining = useCountdown(deadline, view.clockOffsetMs)
  const finishedRound = view.round
  const subtotals = view.roundScores[finishedRound - 1] ?? {}
  const nextRound = finishedRound + 1
  const hasNextRound = nextRound <= 3

  const units = scoreUnits(view)
  const roundScores = units.map((unit) => subtotals[unit.id] ?? 0)
  const best = Math.max(...roundScores)
  const leaders = units.filter((_, index) => roundScores[index] === best)
  const maxRoundScore = Math.max(1, ...roundScores)
  const maxHeight = 200

  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-6 px-4 py-9 text-center sm:px-8">
      <div className="flex flex-col items-center gap-1">
        <HatTip />
        <h2 className="text-[36px] leading-tight font-bold text-balance motion-safe:[animation:tbstamp_460ms_cubic-bezier(0.16,1,0.3,1)] motion-reduce:[animation:tbfade_200ms_ease-out] sm:text-[42px]">
          {t('flow.intermission.heading', { round: finishedRound })}
        </h2>
        <p className="text-ink-muted text-[19px] font-bold text-balance">
          {leaders.length === 1
            ? t('flow.intermission.roundWinner', { name: leaders[0].name })
            : t('flow.intermission.roundTie')}
        </p>
      </div>
      <div className="flex flex-wrap items-end justify-center gap-[22px]">
        {units.map((unit, index) => {
          const roundScore = roundScores[index]
          return (
            <ScoreColumn
              key={unit.id}
              label={unit.name}
              color={teamColor(index)}
              score={roundScore}
              height={Math.max(72, (roundScore / maxRoundScore) * maxHeight)}
              chips={unit.chips}
              riseDelayMs={RISE_START_MS + index * RISE_STAGGER_MS}
            />
          )
        })}
      </div>
      <div className="flex flex-col items-center gap-1">
        <div className="text-4xl font-bold tabular-nums">{remaining}</div>
        <div className="text-ink-muted text-sm font-semibold">
          {t('flow.play.nextRoundIn')}
        </div>
        {hasNextRound && (
          <div className="text-ink-muted text-sm font-bold">
            {t('flow.intermission.nextUp', {
              label: roundLabelForRound(view, t, nextRound),
            })}
          </div>
        )}
      </div>
      <ChunkyButton
        onClick={onStartNextRound}
        disabled={actionsDisabled}
        className="px-10 py-4 text-xl"
      >
        {t('flow.play.startNextRound')}
      </ChunkyButton>
      <div className="border-ink bg-cream rounded-2xl border-4 px-6 py-2.5 text-base font-semibold">
        {t('flow.intermission.allBack', { count: view.hatSize })}
      </div>
    </section>
  )
}
