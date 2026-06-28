import { useTranslation } from 'react-i18next'
import type { Round2Mode } from './protocol'

export default function Round2ModeControl({
  round2Mode,
  hostControls,
  onSelect,
}: {
  round2Mode: Round2Mode
  hostControls: boolean
  onSelect: (mode: Round2Mode) => void
}) {
  const { t } = useTranslation()
  return (
    <div>
      <div className="mb-1.5 text-sm font-semibold opacity-60">
        {t('flow.lobby.round2Mode')}
      </div>
      <div className="flex gap-2">
        {(['charades', 'drawing'] as const).map((mode) => {
          const active = round2Mode === mode
          const labelKey =
            mode === 'charades'
              ? 'flow.lobby.round2Charades'
              : 'flow.lobby.round2Drawing'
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
    </div>
  )
}
