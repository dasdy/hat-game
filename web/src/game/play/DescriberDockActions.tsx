import { useTranslation } from 'react-i18next'
import type { PenaltyMode } from '../protocol'
import { DescriberActionRow, FFADescriberActions } from './DescriberActions'

/**
 * Got it and Discard/Penalty in their compact form, for the play dock (Alias and Charades) and the
 * drawing rail. Neither repeats the Round rule: the screen shows it once, above the dock.
 */
export default function DescriberDockActions({
  hasInHandEntry,
  isFFA,
  guessers,
  penaltyMode,
  showHint = false,
  actionsDisabled = false,
  onGotIt,
  onCredit,
  onPenalty,
}: {
  hasInHandEntry: boolean
  isFFA: boolean
  guessers: { id: string; nickname: string }[]
  penaltyMode: PenaltyMode
  showHint?: boolean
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
