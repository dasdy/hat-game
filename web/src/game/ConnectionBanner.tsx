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
        <div className="border-ink/15 border-t-toy-red h-6 w-6 shrink-0 [animation:tbspin_1s_linear_infinite] rounded-full border-4" />
        <div className="text-left">
          <p className="text-base font-bold">
            {t('flow.connection.reconnecting')}
          </p>
          <p className="text-sm font-medium opacity-60">
            {t('flow.connection.reconnectingBody')}
          </p>
        </div>
        {joinCode && (
          <span className="text-toy-red text-sm font-bold tracking-wide">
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
        <p role="alert" className="text-toy-red text-sm font-semibold">
          {t('flow.connection.commandFailed')}
        </p>
      )}
    </div>
  )
}
