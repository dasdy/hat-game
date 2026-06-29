import { useTranslation } from 'react-i18next'
import { ChunkyButton, Pill } from '../ui/primitives'

interface HandoffSplashProps {
  playerName: string
  context?: string
  actionLabel?: string
  onConfirm: () => void
}

/**
 * Neutral ready splash before author-private or Describer-private data flows on a shared device.
 * Requires an explicit tap to activatePlayer (issue 10).
 */
export default function HandoffSplash({
  playerName,
  context,
  actionLabel,
  onConfirm,
}: HandoffSplashProps) {
  const { t } = useTranslation()
  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-6 px-8 py-12 text-center [background:radial-gradient(circle_at_50%_36%,#fff,#fff6e0)]">
      {context && (
        <Pill className="bg-toy-blue text-base text-white">{context}</Pill>
      )}
      <div className="border-ink bg-toy-red flex h-20 w-20 items-center justify-center rounded-full border-[5px] text-3xl font-bold text-white shadow-[6px_6px_0_#1a1a2e]">
        {playerName.charAt(0).toUpperCase()}
      </div>
      <div>
        <div className="text-lg font-semibold opacity-55">
          {t('flow.handoff.passTo')}
        </div>
        <h2 className="text-4xl leading-tight font-bold">
          {t('flow.handoff.youreUp', { name: playerName })}
        </h2>
      </div>
      <ChunkyButton
        className="rounded-[22px] px-12 py-4 text-2xl"
        onClick={onConfirm}
      >
        {actionLabel ?? t('flow.handoff.confirm', { name: playerName })}
      </ChunkyButton>
      <p className="text-sm font-medium opacity-50">
        {t('flow.handoff.tapWhenHolding', { name: playerName })}
      </p>
    </section>
  )
}
