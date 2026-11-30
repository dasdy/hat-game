import { useTranslation } from 'react-i18next'
import { SegmentedControl } from '../ui/primitives'
import type { PenaltyMode } from './protocol'

/**
 * Penalty mode choice (ADR 0014) with a one-line hint for the active mode only. The lobby
 * settings row supplies the label.
 */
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
    <div className="flex flex-col gap-1">
      <SegmentedControl
        value={penaltyMode}
        onSelect={hostControls ? onSelect : undefined}
        options={[
          { value: 'easy', label: t('flow.lobby.penaltyModeEasy') },
          { value: 'hard', label: t('flow.lobby.penaltyModeHard') },
        ]}
      />
      <p className="text-ink-muted text-[13px] leading-snug font-medium">
        {t(
          penaltyMode === 'easy'
            ? 'flow.lobby.penaltyModeEasyHint'
            : 'flow.lobby.penaltyModeHardHint',
        )}
      </p>
    </div>
  )
}
