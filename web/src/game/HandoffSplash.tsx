import { useTranslation } from 'react-i18next'
import { ChunkyButton, Pill } from '../ui/primitives'

interface HandoffPromptProps {
  playerName: string
  actionLabel?: string
  /** The avatar's fill. The Turn changeover passes the incoming unit's color. */
  avatarColor?: string
  onConfirm: () => void
}

/**
 * The "pass the device" prompt itself: avatar, who to pass to, and the explicit confirm tap.
 * {@link HandoffSplash} frames it on its own; the Turn changeover (Team switch layout A) puts it
 * on the paper card over the incoming unit's color.
 */
export function HandoffPrompt({
  playerName,
  actionLabel,
  avatarColor = '#ff5a5f',
  onConfirm,
}: HandoffPromptProps) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center gap-5 text-center">
      <div
        className="border-ink text-ink flex h-20 w-20 items-center justify-center rounded-full border-[5px] text-3xl font-bold shadow-[6px_6px_0_#1a1a2e]"
        style={{ background: avatarColor }}
      >
        {playerName.charAt(0).toUpperCase()}
      </div>
      <div>
        <div className="text-lg font-semibold opacity-55">
          {t('flow.handoff.passTo')}
        </div>
        <h2 className="text-4xl leading-tight font-bold text-balance">
          {t('flow.handoff.youreUp', { name: playerName })}
        </h2>
      </div>
      <ChunkyButton
        className="rounded-[22px] px-10 py-4 text-2xl"
        onClick={onConfirm}
      >
        {actionLabel ?? t('flow.handoff.confirm', { name: playerName })}
      </ChunkyButton>
      <p className="text-sm font-medium opacity-50">
        {t('flow.handoff.tapWhenHolding', { name: playerName })}
      </p>
    </div>
  )
}

interface HandoffSplashProps extends HandoffPromptProps {
  context?: string
}

/**
 * Neutral ready splash before author-private or Describer-private data flows on a shared device.
 * Requires an explicit tap to activatePlayer (issue 10).
 */
export default function HandoffSplash({
  context,
  ...prompt
}: HandoffSplashProps) {
  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-6 px-8 py-12 text-center [background:radial-gradient(circle_at_50%_36%,#fff,#fff6e0)]">
      {context && (
        <Pill className="bg-toy-blue text-ink text-base">{context}</Pill>
      )}
      <HandoffPrompt {...prompt} />
    </section>
  )
}
