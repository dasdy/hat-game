import { useTranslation } from 'react-i18next'

export function PenaltyBadge({ count }: { count: number }) {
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

export function TurnHud({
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
