import { useTranslation } from 'react-i18next'
import { ChunkyButton } from '../../ui/primitives'
import type { GameView } from '../gameView'
import { ScoreColumn } from '../ScoreColumn'
import { scoreUnits } from '../scoreUnits'
import { teamColor } from '../teamColors'
import { roundLabelForRound, useCountdown } from './playUtils'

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
  const maxRoundScore = Math.max(
    1,
    ...units.map((unit) => subtotals[unit.id] ?? 0),
  )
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
        {units.map((unit, index) => {
          const roundScore = subtotals[unit.id] ?? 0
          return (
            <ScoreColumn
              key={unit.id}
              label={unit.name}
              color={teamColor(index)}
              score={roundScore}
              height={Math.max(72, (roundScore / maxRoundScore) * maxHeight)}
              chips={unit.chips}
            />
          )
        })}
      </div>
      <div className="flex flex-col items-center gap-1">
        <div className="text-4xl font-bold tabular-nums">{remaining}</div>
        <div className="text-sm font-semibold opacity-55">
          {t('flow.play.nextRoundIn')}
        </div>
        {hasNextRound && (
          <div className="text-sm font-bold opacity-70">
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
