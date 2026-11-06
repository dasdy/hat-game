import { useTranslation } from 'react-i18next'
import { SegmentedControl } from '../ui/primitives'
import type { Round2Mode } from './protocol'

/** Round 2 conveyance choice. The lobby settings row supplies the label. */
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
    <SegmentedControl
      value={round2Mode}
      onSelect={hostControls ? onSelect : undefined}
      options={[
        { value: 'charades', label: t('flow.lobby.round2Charades') },
        { value: 'drawing', label: t('flow.lobby.round2Drawing') },
      ]}
    />
  )
}
