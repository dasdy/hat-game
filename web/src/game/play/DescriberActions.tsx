import { useTranslation } from 'react-i18next'
import { ChunkyButton } from '../../ui/primitives'

export function DescriberActionRow({
  gotItLabel,
  actionsDisabled = false,
  onGotIt,
  onPenalty,
}: {
  gotItLabel: string
  actionsDisabled?: boolean
  onGotIt: () => void
  onPenalty: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex items-center gap-4">
        <ChunkyButton
          className="rounded-3xl border-[6px] px-14 py-5 text-3xl shadow-[7px_7px_0_#1a1a2e]"
          disabled={actionsDisabled}
          onClick={onGotIt}
        >
          {gotItLabel}
        </ChunkyButton>
        <ChunkyButton
          variant="red-outline"
          onClick={onPenalty}
          disabled={actionsDisabled}
          className="rounded-3xl border-[6px] px-8 py-5 text-2xl shadow-[7px_7px_0_#ff5a5f]"
        >
          {t('flow.play.penalty')}
        </ChunkyButton>
      </div>
      <p className="max-w-[540px] text-center text-sm font-medium opacity-55">
        {t('flow.play.penaltyHint')}
      </p>
    </div>
  )
}

export function FFADescriberActions({
  guessers,
  actionsDisabled = false,
  onCredit,
  onPenalty,
}: {
  guessers: { id: string; nickname: string }[]
  actionsDisabled?: boolean
  onCredit: (guesserId: string) => void
  onPenalty: () => void
}) {
  const { t } = useTranslation()
  if (guessers.length <= 1) {
    return (
      <DescriberActionRow
        gotItLabel={t('flow.play.gotIt')}
        actionsDisabled={actionsDisabled}
        onGotIt={() => {
          if (guessers[0]) {
            onCredit(guessers[0].id)
          }
        }}
        onPenalty={onPenalty}
      />
    )
  }
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <p className="text-center text-sm font-semibold opacity-60">
        {t('flow.play.whoGuessed')}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {guessers.map((guesser) => (
          <ChunkyButton
            key={guesser.id}
            className="py-3 text-lg"
            disabled={actionsDisabled}
            onClick={() => {
              onCredit(guesser.id)
            }}
          >
            {guesser.nickname}
          </ChunkyButton>
        ))}
      </div>
      <ChunkyButton
        variant="red-outline"
        onClick={onPenalty}
        disabled={actionsDisabled}
        className="rounded-3xl border-[6px] px-8 py-4 text-xl shadow-[7px_7px_0_#ff5a5f]"
      >
        {t('flow.play.penalty')}
      </ChunkyButton>
      <p className="text-center text-sm font-medium opacity-55">
        {t('flow.play.penaltyHint')}
      </p>
    </div>
  )
}
