import { useTranslation } from 'react-i18next'
import InlineConfirm from '../ui/InlineConfirm'
import { SegmentedControl } from '../ui/primitives'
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
      <InlineConfirm
        message={t('flow.lobby.confirmFormatToFFA')}
        confirmLabel={t('flow.lobby.confirmFormatConfirm')}
        cancelLabel={t('flow.lobby.confirmFormatCancel')}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    )
  }

  return (
    <SegmentedControl
      value={playFormat}
      onSelect={hostControls ? onRequest : undefined}
      options={[
        { value: 'teams', label: t('flow.lobby.playFormatTeams') },
        { value: 'freeForAll', label: t('flow.lobby.playFormatFreeForAll') },
      ]}
    />
  )
}
