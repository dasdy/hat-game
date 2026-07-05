import { useTranslation } from 'react-i18next'
import type { PenaltyMode } from '../protocol'

// The tally is the same count in both modes; Easy relabels a Penalty as a "discard" (issue 69).
export function PenaltyBadge({
  count,
  penaltyMode,
}: {
  count: number
  penaltyMode: PenaltyMode
}) {
  const { t } = useTranslation()
  if (count <= 0) {
    return null
  }
  const labelKey =
    penaltyMode === 'easy' ? 'flow.play.discardBadge' : 'flow.play.penaltyBadge'
  return (
    <span className="border-ink bg-ink rounded-full border-4 px-[18px] py-1.5 text-lg font-bold text-white">
      {t(labelKey, { count })}
    </span>
  )
}

// The Hat count is surfaced once, globally, by HatCountPill (issue 74); this shows only the
// running Turn score.
export function TurnHud({ turnScore }: { turnScore: number }) {
  const { t } = useTranslation()
  const scoreLabel =
    turnScore >= 0 ? `+${String(turnScore)}` : String(turnScore)
  return (
    <span className="border-ink bg-toy-green rounded-full border-4 px-[18px] py-1.5 text-lg font-bold text-white">
      {t('flow.play.turnScore', { score: scoreLabel })}
    </span>
  )
}
