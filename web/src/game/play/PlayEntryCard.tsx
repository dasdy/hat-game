import { useTranslation } from 'react-i18next'

export default function PlayEntryCard({
  entryText,
  size = 'large',
}: {
  entryText: string
  size?: 'large' | 'compact'
}) {
  const { t } = useTranslation()
  const isCompact = size === 'compact'

  return (
    <div
      className={`border-ink bg-toy-yellow [animation:tbpulse_3s_ease-in-out_infinite] rounded-[28px] border-[6px] text-center shadow-[9px_9px_0_#1a1a2e] ${
        isCompact ? 'w-full max-w-xl px-8 py-5' : 'px-[70px] py-9'
      }`}
    >
      <div
        className={`font-bold tracking-widest opacity-55 ${
          isCompact ? 'mb-1.5 text-sm' : 'mb-2 text-sm'
        }`}
      >
        {t('flow.play.describeThis')}
      </div>
      <div
        className={`font-bold break-words ${
          isCompact ? 'text-4xl leading-tight' : 'text-[56px] leading-none'
        }`}
      >
        {entryText}
      </div>
    </div>
  )
}
