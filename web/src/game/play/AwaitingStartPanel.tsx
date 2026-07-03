import { useTranslation } from 'react-i18next'
import { ChunkyButton, Pill } from '../../ui/primitives'
import type { GameView } from '../gameView'
import LiveScoreStrip from './LiveScoreStrip'
import PlayLeaveButton from './PlayLeaveButton'
import { roundLabel, ruleHintKey, ruleKeyForView } from './playUtils'

function AwaitingStart({
  isDescriber,
  describerName,
  teamName,
  isFFA,
  hatEmpty,
  actionsDisabled = false,
  onStart,
}: {
  isDescriber: boolean
  describerName: string
  teamName: string
  isFFA: boolean
  hatEmpty: boolean
  actionsDisabled?: boolean
  onStart: () => void
}) {
  const { t } = useTranslation()
  if (hatEmpty) {
    return (
      <p className="text-center text-lg font-semibold opacity-70">
        {t('flow.play.hatEmpty')}
      </p>
    )
  }
  if (isDescriber) {
    return (
      <>
        <p className="text-center text-lg font-semibold opacity-70">
          {isFFA
            ? t('flow.play.youDescribeFFA')
            : t('flow.play.youDescribeFor', { team: teamName })}
        </p>
        <ChunkyButton
          className="px-10 py-4"
          disabled={actionsDisabled}
          onClick={onStart}
        >
          {t('flow.play.startTurn')}
        </ChunkyButton>
      </>
    )
  }
  return (
    <p className="text-center text-lg font-semibold opacity-70">
      {isFFA
        ? t('flow.play.waitingForStartFFA', { name: describerName })
        : t('flow.play.waitingForStart', {
            name: describerName,
            team: teamName,
          })}
    </p>
  )
}

export default function AwaitingStartPanel({
  view,
  isDescriber,
  describerName,
  teamName,
  isFFA,
  actionsDisabled = false,
  onStart,
  onLeave,
}: {
  view: GameView
  isDescriber: boolean
  describerName: string
  teamName: string
  isFFA: boolean
  actionsDisabled?: boolean
  onStart: () => void
  onLeave: () => void
}) {
  const { t } = useTranslation()
  const ruleKey = ruleKeyForView(view)

  return (
    <section className="flex min-h-full flex-col items-center gap-6 px-8 py-9">
      <div className="flex flex-col items-center gap-2 text-center">
        <Pill className="bg-toy-yellow text-ink">{roundLabel(view, t)}</Pill>
        <p className="text-sm font-medium opacity-60">
          {t(ruleHintKey(ruleKey))}
        </p>
      </div>
      <LiveScoreStrip view={view} variant="awaiting" />
      <div className="flex w-full max-w-md flex-col items-center gap-4">
        <AwaitingStart
          isDescriber={isDescriber}
          describerName={describerName}
          teamName={teamName}
          isFFA={isFFA}
          hatEmpty={view.hatSize === 0}
          actionsDisabled={actionsDisabled}
          onStart={onStart}
        />
      </div>
      <PlayLeaveButton onLeave={onLeave} />
    </section>
  )
}
