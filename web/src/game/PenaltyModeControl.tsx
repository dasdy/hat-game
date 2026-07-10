import { useTranslation } from 'react-i18next'
import type { PenaltyMode } from './protocol'

export default function PenaltyModeControl({
  penaltyMode,
  hostControls,
  onSelect,
}: {
  penaltyMode: PenaltyMode
  hostControls: boolean
  onSelect: (mode: PenaltyMode) => void
}) {
  const { t } = useTranslation()
  return (
    <div>
      <div className="mb-1.5 text-sm font-semibold opacity-60">
        {t('flow.lobby.penaltyMode')}
      </div>
      <div className="flex gap-2">
        {(['easy', 'hard'] as const).map((mode) => {
          const active = penaltyMode === mode
          const labelKey =
            mode === 'easy'
              ? 'flow.lobby.penaltyModeEasy'
              : 'flow.lobby.penaltyModeHard'
          if (hostControls) {
            return (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  onSelect(mode)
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
              key={mode}
              className={`flex-1 rounded-xl border-3 px-2 py-2 text-center text-sm font-bold ${
                active ? 'border-ink bg-white' : 'border-transparent opacity-40'
              }`}
            >
              {t(labelKey)}
            </span>
          )
        })}
      </div>
      <p className="mt-1.5 max-w-xs text-xs font-medium opacity-60">
        {t('flow.lobby.penaltyModeHint')}
      </p>
    </div>
  )
}
