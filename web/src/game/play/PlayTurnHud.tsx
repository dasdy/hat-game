import { useTranslation } from 'react-i18next'
import type { PenaltyMode } from '../protocol'

/**
 * The running Turn tally as one chip: the Turn score, and, once there is one, the discard or
 * Penalty count as a second segment of the same chip. It used to be two separate pills at a larger
 * size than the role pill beside them, which wrapped into a stack above the clock on a phone and
 * outranked the "you describe" line. The Hat count lives once, in the play top bar (issue 74).
 *
 * The tally is the same count in both modes; Easy relabels a Penalty as a "discard" (issue 69).
 */
export function TurnTally({
  turnScore,
  penaltyCount = 0,
  penaltyMode = 'easy',
  stacked = false,
}: {
  turnScore: number
  penaltyCount?: number
  penaltyMode?: PenaltyMode
  /** Segments one above the other, for a narrow rail beside the clock (the Drawing Turn rail). */
  stacked?: boolean
}) {
  const { t } = useTranslation()
  const scoreLabel =
    turnScore >= 0 ? `+${String(turnScore)}` : String(turnScore)
  const penaltyKey =
    penaltyMode === 'easy' ? 'flow.play.discardBadge' : 'flow.play.penaltyBadge'
  return (
    <span
      className={`border-ink inline-flex items-stretch overflow-hidden border-4 bg-white text-[15px] font-bold whitespace-nowrap tabular-nums ${stacked ? 'flex-col rounded-[14px]' : 'rounded-full'}`}
    >
      <span className="bg-toy-green text-ink px-4 py-2">
        {t('flow.play.turnScore', { score: scoreLabel })}
      </span>
      {penaltyCount > 0 && (
        <span
          className={`border-ink text-ink px-4 py-2 ${stacked ? 'border-t-4' : 'border-l-4'}`}
        >
          {t(penaltyKey, { count: penaltyCount })}
        </span>
      )}
    </span>
  )
}
