import { useTranslation } from 'react-i18next'
import { ChunkyButton } from '../ui/primitives'

interface HandoffPromptProps {
  playerName: string
  actionLabel?: string
  /** The avatar's fill. The Turn changeover passes the incoming unit's color. */
  avatarColor?: string
  onConfirm: () => void
}

/**
 * The "pass the device" prompt on a shared device: avatar, who to pass to, and the explicit
 * confirm tap that activates the Player (issue 10). It shows before author-private or
 * Describer-private data, always on the color takeover's paper card (`ChangeoverFrame`).
 */
export default function HandoffPrompt({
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
        <div className="text-ink-muted text-lg font-semibold">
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
      <p className="text-ink-muted text-sm font-medium">
        {t('flow.handoff.tapWhenHolding', { name: playerName })}
      </p>
    </div>
  )
}
