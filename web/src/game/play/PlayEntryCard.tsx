import { useTranslation } from 'react-i18next'

/**
 * How much room the Entry needs. A word longer than ~10 letters at the large size overflows a
 * 390 px card, so the size steps down on the longest word as well as on the total length.
 */
function entryLength(text: string): 'short' | 'long' | 'veryLong' {
  const longestWord = Math.max(
    0,
    ...text.split(/\s+/).map((word) => word.length),
  )
  if (longestWord > 16 || text.length > 40) {
    return 'veryLong'
  }
  if (longestWord > 9 || text.length > 20) {
    return 'long'
  }
  return 'short'
}

const LARGE_TEXT = {
  short: 'text-[clamp(2.5rem,12vw,3.5rem)] leading-none',
  long: 'text-[clamp(2rem,8.5vw,2.75rem)] leading-tight',
  veryLong: 'text-[clamp(1.5rem,6.5vw,2.25rem)] leading-tight',
} as const

export default function PlayEntryCard({
  entryText,
  size = 'large',
  verb = 'describe',
}: {
  entryText: string
  /** The drawing Round's card says "Draw this": the canvas below it is the describing. */
  verb?: 'describe' | 'draw'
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
          : `border-ink bg-toy-yellow min-w-0 rounded-[28px] border-[6px] text-center shadow-[9px_9px_0_#1a1a2e] motion-safe:[animation:tbpulse_3s_ease-in-out_infinite] ${
              isCompact
                ? 'self-stretch px-5 py-4'
                : 'w-full max-w-[560px] px-5 py-6 sm:w-auto sm:min-w-[360px] sm:px-[70px] sm:py-9'
            }`
      }
    >
      <div
        className={`text-ink-muted font-bold tracking-widest ${
          isInline
            ? 'text-[13px]'
            : isCompact
              ? 'mb-1.5 text-sm'
              : 'mb-2 text-sm'
        }`}
      >
        {verb === 'draw'
          ? t('flow.play.drawThis')
          : t('flow.play.describeThis')}
      </div>
      {/* `anywhere` breaks a word that still cannot fit; `hyphens` marks the break where the
          document language has a dictionary. */}
      <div
        className={`font-bold text-balance [overflow-wrap:anywhere] hyphens-auto ${
          isInline
            ? 'text-xl leading-tight'
            : isCompact
              ? 'text-2xl leading-tight'
              : LARGE_TEXT[entryLength(entryText)]
        }`}
      >
        {entryText}
      </div>
    </div>
  )
}
