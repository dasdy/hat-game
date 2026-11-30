import { useTranslation } from 'react-i18next'
import TimerDial from '../../components/TimerDial'
import type { PenaltyMode } from '../protocol'
import { Pill } from '../../ui/primitives'
import { SM_QUERY, useMediaQuery } from '../../ui/useMediaQuery'
import { penaltyCopy } from './penaltyCopy'
import PlayEntryCard from './PlayEntryCard'
import PlayLeaveButton from './PlayLeaveButton'
import { TurnTally } from './PlayTurnHud'
import { PLAY_GRADIENT } from './playUtils'

/**
 * The Describer's live Turn (Alias and Charades). The Round and the Hat count live in the play top
 * bar and Got it and Discard in the play dock (PlayView mounts both through PlayFrame), so this is
 * the middle of the screen only: who describes, the clock, the Entry, and the rules.
 */
export default function DescriberPlayLayout({
  youName,
  teamName,
  unitColor,
  isFFA,
  remaining,
  totalSeconds,
  entryText,
  hasInHandEntry,
  ruleHint,
  penaltyCount,
  penaltyMode,
  turnScore,
  onLeave,
}: {
  youName: string
  teamName: string
  /** The describing unit's roster color: the role pill wears it, as the changeover did. */
  unitColor: string
  isFFA: boolean
  remaining: number
  totalSeconds: number
  entryText: string
  hasInHandEntry: boolean
  ruleHint: string
  penaltyCount: number
  penaltyMode: PenaltyMode
  turnScore: number
  onLeave: () => void
}) {
  const { t } = useTranslation()
  // A phone keeps the clock, the Entry and the dock on one screen with a smaller dial.
  const roomy = useMediaQuery(SM_QUERY)
  const roleLabel = youName
    ? t('flow.play.youDescribeNamed', { name: youName })
    : isFFA
      ? t('flow.play.youDescribeFFA')
      : t('flow.play.youDescribeFor', { team: teamName })

  return (
    <section
      className={`flex flex-col items-center justify-center gap-4 px-4 py-5 sm:gap-5 sm:p-9 ${PLAY_GRADIENT}`}
    >
      <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
        <Pill
          className="text-ink text-[15px]"
          style={{ background: unitColor }}
        >
          {roleLabel}
        </Pill>
        <TurnTally
          turnScore={turnScore}
          penaltyCount={penaltyCount}
          penaltyMode={penaltyMode}
        />
      </div>
      <TimerDial
        size={roomy ? 200 : 136}
        seconds={remaining}
        stroke="#2ec27e"
        totalSeconds={totalSeconds}
      />
      {hasInHandEntry && <PlayEntryCard entryText={entryText} size="large" />}
      <div className="text-ink-muted flex max-w-[540px] flex-col gap-1 text-center text-[15px] font-medium text-pretty">
        <p>{ruleHint}</p>
        {hasInHandEntry && <p>{t(penaltyCopy(penaltyMode).hint)}</p>}
      </div>
      <PlayLeaveButton onLeave={onLeave} />
    </section>
  )
}
