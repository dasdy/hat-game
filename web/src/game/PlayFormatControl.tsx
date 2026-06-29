import { useTranslation } from 'react-i18next'
import { ChunkyButton } from '../ui/primitives'
import type { PlayFormat } from './protocol'

interface PlayFormatControlProps {
  playFormat: PlayFormat
  hostControls: boolean
  pendingFormat: PlayFormat | null
  onRequest: (format: PlayFormat) => void
  onConfirm: () => void
  onCancel: () => void
}

export default function PlayFormatControl({
  playFormat,
  hostControls,
  pendingFormat,
  onRequest,
  onConfirm,
  onCancel,
}: PlayFormatControlProps) {
  const { t } = useTranslation()

  // A confirmation is only ever raised for the switch to Free-for-all (it discards Team
  // assignments). Switching back to Teams discards nothing and applies without a prompt, so
  // there is no confirm-to-Teams message.
  if (pendingFormat === 'freeForAll') {
    return (
      <div className="rounded-xl border-3 border-[#ff9f43] bg-[#fff8ef] p-3">
        <p className="mb-3 text-sm font-medium">
          {t('flow.lobby.confirmFormatToFFA')}
        </p>
        <div className="flex flex-wrap gap-2">
          <ChunkyButton className="px-3 py-1.5 text-sm" onClick={onConfirm}>
            {t('flow.lobby.confirmFormatConfirm')}
          </ChunkyButton>
          <button
            type="button"
            onClick={onCancel}
            className="text-sm font-semibold underline opacity-60"
          >
            {t('flow.lobby.confirmFormatCancel')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-1.5 text-sm font-semibold opacity-60">
        {t('flow.lobby.playFormat')}
      </div>
      <div className="flex gap-2">
        {(['teams', 'freeForAll'] as const).map((format) => {
          const active = playFormat === format
          const labelKey =
            format === 'teams'
              ? 'flow.lobby.playFormatTeams'
              : 'flow.lobby.playFormatFreeForAll'
          if (hostControls) {
            return (
              <button
                key={format}
                type="button"
                onClick={() => {
                  onRequest(format)
                }}
                className={`flex-1 rounded-xl border-3 px-2 py-2 text-sm font-bold ${
                  active
                    ? 'border-ink bg-toy-yellow'
                    : 'border-ink/30 bg-white opacity-70'
                }`}
              >
                {t(labelKey)}
              </button>
            )
          }
          return (
            <span
              key={format}
              className={`flex-1 rounded-xl border-3 px-2 py-2 text-center text-sm font-bold ${
                active ? 'border-ink bg-white' : 'border-transparent opacity-40'
              }`}
            >
              {t(labelKey)}
            </span>
          )
        })}
      </div>
    </div>
  )
}
