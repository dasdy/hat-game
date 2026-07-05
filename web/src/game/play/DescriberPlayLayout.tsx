import { useTranslation } from 'react-i18next'
import TimerDial from '../../components/TimerDial'
import type { PenaltyMode } from '../protocol'
import { Pill } from '../../ui/primitives'
import { DescriberActionRow, FFADescriberActions } from './DescriberActions'
import PlayEntryCard from './PlayEntryCard'
import PlayLeaveButton from './PlayLeaveButton'
import { PenaltyBadge, TurnHud } from './PlayTurnHud'
import { PLAY_GRADIENT } from './playUtils'

export default function DescriberPlayLayout({
  youName,
  teamName,
  isFFA,
  roundLabel,
  remaining,
  totalSeconds,
  entryText,
  hasInHandEntry,
  ruleHint,
  guessers,
  penaltyCount,
  penaltyMode,
  turnScore,
  actionsDisabled = false,
  onGotIt,
  onCredit,
  onPenalty,
  onLeave,
}: {
  youName: string
  teamName: string
  isFFA: boolean
  roundLabel: string
  remaining: number
  totalSeconds: number
  entryText: string
  hasInHandEntry: boolean
  ruleHint: string
  guessers: { id: string; nickname: string }[]
  penaltyCount: number
  penaltyMode: PenaltyMode
  turnScore: number
  actionsDisabled?: boolean
  onGotIt: () => void
  onCredit: (guesserId: string) => void
  onPenalty: () => void
  onLeave: () => void
}) {
  const { t } = useTranslation()
  const roleLabel = youName
    ? t('flow.play.youDescribeNamed', { name: youName })
    : isFFA
      ? t('flow.play.youDescribeFFA')
      : t('flow.play.youDescribeFor', { team: teamName })

  return (
    <section
      className={`flex min-h-full flex-col items-center justify-center gap-5 p-9 ${PLAY_GRADIENT}`}
    >
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Pill className="bg-toy-yellow text-ink text-[15px]">{roundLabel}</Pill>
        <Pill className="bg-toy-red text-[15px] text-white">{roleLabel}</Pill>
        <PenaltyBadge count={penaltyCount} penaltyMode={penaltyMode} />
        <TurnHud turnScore={turnScore} />
      </div>
      <TimerDial
        size={200}
        seconds={remaining}
        stroke="#ff5a5f"
        totalSeconds={totalSeconds}
      />
      {hasInHandEntry && <PlayEntryCard entryText={entryText} size="large" />}
      <p className="max-w-[540px] text-center text-[15px] font-medium opacity-55">
        {ruleHint}
      </p>
      {hasInHandEntry &&
        (isFFA ? (
          <FFADescriberActions
            guessers={guessers}
            penaltyMode={penaltyMode}
            actionsDisabled={actionsDisabled}
            onCredit={onCredit}
            onPenalty={onPenalty}
          />
        ) : (
          <DescriberActionRow
            gotItLabel={t('flow.play.gotIt')}
            penaltyMode={penaltyMode}
            actionsDisabled={actionsDisabled}
            onGotIt={onGotIt}
            onPenalty={onPenalty}
          />
        ))}
      <PlayLeaveButton onLeave={onLeave} />
    </section>
  )
}
