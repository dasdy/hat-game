import { useTranslation } from 'react-i18next'
import { DescriberActionRow, FFADescriberActions } from './DescriberActions'

export default function DrawingDescriberControls({
  ruleHint,
  hasInHandEntry,
  isFFA,
  guessers,
  onGotIt,
  onCredit,
  onPenalty,
}: {
  ruleHint: string
  hasInHandEntry: boolean
  isFFA: boolean
  guessers: { id: string; nickname: string }[]
  onGotIt: () => void
  onCredit: (guesserId: string) => void
  onPenalty: () => void
}) {
  const { t } = useTranslation()

  if (!hasInHandEntry) {
    return null
  }

  return (
    <>
      <p className="max-w-md text-center text-sm font-medium opacity-55">
        {ruleHint}
      </p>
      {isFFA ? (
        <FFADescriberActions
          guessers={guessers}
          onCredit={onCredit}
          onPenalty={onPenalty}
        />
      ) : (
        <DescriberActionRow
          gotItLabel={t('flow.play.gotIt')}
          onGotIt={onGotIt}
          onPenalty={onPenalty}
        />
      )}
    </>
  )
}
