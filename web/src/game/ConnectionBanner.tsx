import { useTranslation } from 'react-i18next'
import { ChunkyButton } from '../ui/primitives'

interface ConnectionBannerProps {
  joinCode?: string
  commandBlocked?: boolean
  onRetry: () => void
}

export default function ConnectionBanner({
  joinCode,
  commandBlocked,
  onRetry,
}: ConnectionBannerProps) {
  const { t } = useTranslation()

  return (
    <div
      role="status"
      className="border-ink bg-toy-yellow sticky top-0 z-50 flex flex-col items-center gap-2 border-b-4 px-4 py-3 text-center"
    >
      <div className="flex flex-wrap items-center justify-center gap-3">
        {/* Spins when motion is allowed; under reduced motion it breathes in place instead, so the
            banner still reads as "working" without the rotation. */}
        <div
          aria-hidden="true"
          className="border-ink/15 border-t-toy-red h-6 w-6 shrink-0 rounded-full border-4 motion-safe:[animation:tbspin_1s_linear_infinite] motion-reduce:[animation:tbbreathe_2s_ease-in-out_infinite]"
        />
        <div className="text-left">
          <p className="text-base font-bold">
            {t('flow.connection.reconnecting')}
          </p>
          <p className="text-ink-muted text-sm font-medium">
            {t('flow.connection.reconnectingBody')}
          </p>
        </div>
        {joinCode && (
          <span className="text-danger-ink text-sm font-bold tracking-wide">
            {joinCode}
          </span>
        )}
        <ChunkyButton
          variant="white"
          className="px-3 py-1 text-sm"
          onClick={onRetry}
        >
          {t('flow.connection.retry')}
        </ChunkyButton>
      </div>
      {commandBlocked && (
        <p role="alert" className="text-danger-ink text-sm font-semibold">
          {t('flow.connection.commandFailed')}
        </p>
      )}
    </div>
  )
}
