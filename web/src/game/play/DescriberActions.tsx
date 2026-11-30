import { useTranslation } from 'react-i18next'
import type { CSSProperties } from 'react'
import { ChunkyButton } from '../../ui/primitives'
import type { PenaltyMode } from '../protocol'
import { penaltyCopy } from './penaltyCopy'

const compactActionStyle: CSSProperties = {
  padding: '1.25rem 0.5rem',
  fontSize: '1.125rem',
  lineHeight: 1.25,
  overflowWrap: 'anywhere',
}

export function DescriberActionRow({
  gotItLabel,
  penaltyMode,
  compact = false,
  showHint = true,
  actionsDisabled = false,
  onGotIt,
  onPenalty,
}: {
  gotItLabel: string
  penaltyMode: PenaltyMode
  compact?: boolean
  /** The phone drawing layout drops the one-line hint to keep the Turn on one screen. */
  showHint?: boolean
  actionsDisabled?: boolean
  onGotIt: () => void
  onPenalty: () => void
}) {
  const { t } = useTranslation()
  const copy = penaltyCopy(penaltyMode)
  return (
    <div
      className={`flex flex-col items-center gap-3 ${compact ? 'w-full min-w-0' : ''}`}
    >
      <div
        className={
          compact
            ? 'grid w-full min-w-0 grid-cols-2 gap-2 pr-2'
            : 'flex items-center gap-4'
        }
      >
        <ChunkyButton
          className={`rounded-3xl border-[6px] py-5 shadow-[7px_7px_0_#1a1a2e] ${
            compact ? 'min-w-0' : 'px-14 text-3xl'
          }`}
          style={compact ? compactActionStyle : undefined}
          disabled={actionsDisabled}
          onClick={onGotIt}
        >
          {gotItLabel}
        </ChunkyButton>
        <ChunkyButton
          variant="red-outline"
          onClick={onPenalty}
          disabled={actionsDisabled}
          className={`rounded-3xl border-[6px] py-5 shadow-[7px_7px_0_#ff5a5f] ${
            compact ? 'min-w-0' : 'px-8 text-2xl'
          }`}
          style={compact ? compactActionStyle : undefined}
        >
          {t(copy.label)}
        </ChunkyButton>
      </div>
      {showHint && (
        <p className="text-ink-muted max-w-[540px] text-center text-sm font-medium">
          {t(copy.hint)}
        </p>
      )}
    </div>
  )
}

export function FFADescriberActions({
  guessers,
  penaltyMode,
  compact = false,
  showHint = true,
  actionsDisabled = false,
  onCredit,
  onPenalty,
}: {
  guessers: { id: string; nickname: string }[]
  penaltyMode: PenaltyMode
  compact?: boolean
  showHint?: boolean
  actionsDisabled?: boolean
  onCredit: (guesserId: string) => void
  onPenalty: () => void
}) {
  const { t } = useTranslation()
  const copy = penaltyCopy(penaltyMode)
  if (guessers.length <= 1) {
    return (
      <DescriberActionRow
        gotItLabel={t('flow.play.gotIt')}
        penaltyMode={penaltyMode}
        compact={compact}
        showHint={showHint}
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
    <div
      className={`flex w-full max-w-md flex-col gap-3 ${compact ? 'min-w-0 pr-2' : ''}`}
    >
      <p className="text-ink-muted text-center text-sm font-semibold">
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
        className={`rounded-3xl border-[6px] py-4 shadow-[7px_7px_0_#ff5a5f] ${
          compact ? 'min-w-0' : 'px-8 text-xl'
        }`}
        style={compact ? compactActionStyle : undefined}
      >
        {t(copy.label)}
      </ChunkyButton>
      {showHint && (
        <p className="text-ink-muted text-center text-sm font-medium">
          {t(copy.hint)}
        </p>
      )}
    </div>
  )
}
