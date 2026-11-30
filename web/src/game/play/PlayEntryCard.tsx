import { useTranslation } from 'react-i18next'

export default function PlayEntryCard({
  entryText,
  size = 'large',
}: {
  entryText: string
  /** `inline` is the phone drawing header: one short card beside the timer. */
  size?: 'large' | 'compact' | 'inline'
}) {
  const { t } = useTranslation()
  const isCompact = size === 'compact'
  const isInline = size === 'inline'

  return (
    <div
      className={
        isInline
          ? 'border-ink bg-toy-yellow min-w-0 flex-1 rounded-[18px] border-4 px-3 py-1.5 text-center shadow-[4px_4px_0_#1a1a2e]'
          : `border-ink bg-toy-yellow rounded-[28px] border-[6px] text-center shadow-[9px_9px_0_#1a1a2e] motion-safe:[animation:tbpulse_3s_ease-in-out_infinite] ${
              isCompact ? 'self-stretch px-5 py-4' : 'px-[70px] py-9'
            }`
      }
    >
      <div
        className={`font-bold tracking-widest opacity-55 ${
          isInline ? 'text-xs' : isCompact ? 'mb-1.5 text-sm' : 'mb-2 text-sm'
        }`}
      >
        {t('flow.play.describeThis')}
      </div>
      <div
        className={`font-bold break-words ${
          isInline
            ? 'text-xl leading-tight'
            : isCompact
              ? 'text-2xl leading-tight'
              : 'text-[56px] leading-none'
        }`}
      >
        {entryText}
      </div>
    </div>
  )
}
