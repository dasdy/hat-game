import { useTranslation } from 'react-i18next'
import type { PenaltyMode } from '../protocol'
import { DescriberActionRow, FFADescriberActions } from './DescriberActions'

/**
 * Got it and Discard/Penalty for the drawing Describer. The Round rule is not repeated here: in
 * Drawing layout A it appears once, as the sticker on the canvas.
 */
export default function DrawingDescriberControls({
  hasInHandEntry,
  isFFA,
  guessers,
  penaltyMode,
  showHint,
  actionsDisabled = false,
  onGotIt,
  onCredit,
  onPenalty,
}: {
  hasInHandEntry: boolean
  isFFA: boolean
  guessers: { id: string; nickname: string }[]
  penaltyMode: PenaltyMode
  showHint: boolean
  actionsDisabled?: boolean
  onGotIt: () => void
  onCredit: (guesserId: string) => void
  onPenalty: () => void
}) {
  const { t } = useTranslation()

  if (!hasInHandEntry) {
    return null
  }

  return isFFA ? (
    <FFADescriberActions
      guessers={guessers}
      penaltyMode={penaltyMode}
      compact
      showHint={showHint}
      actionsDisabled={actionsDisabled}
      onCredit={onCredit}
      onPenalty={onPenalty}
    />
  ) : (
    <DescriberActionRow
      gotItLabel={t('flow.play.gotIt')}
      penaltyMode={penaltyMode}
      compact
      showHint={showHint}
      actionsDisabled={actionsDisabled}
      onGotIt={onGotIt}
      onPenalty={onPenalty}
    />
  )
}
