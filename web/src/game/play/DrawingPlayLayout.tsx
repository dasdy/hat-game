import { useTranslation } from 'react-i18next'
import TimerDial from '../../components/TimerDial'
import { Pill } from '../../ui/primitives'
import type { CanvasView, GameView } from '../connection'
import DrawingBoard from '../DrawingBoard'
import type { StrokeTrafficSnapshot } from '../../drawing/strokeTraffic'
import type { GameActions } from '../useGame'
import DrawingDescriberControls from './DrawingDescriberControls'
import GuesserHeadlines from './GuesserHeadlines'
import PlayEntryCard from './PlayEntryCard'
import PlayLeaveButton from './PlayLeaveButton'
import { PenaltyBadge, TurnHud } from './PlayTurnHud'
import { PLAY_GRADIENT, roundLabel } from './playUtils'

export default function DrawingPlayLayout({
  view,
  canvas,
  actions,
  strokeTraffic,
  isDescriber,
  isGuesser,
  isFFA,
  youName,
  describerName,
  teamName,
  remaining,
  ruleKey,
  onLeave,
}: {
  view: GameView
  canvas: CanvasView
  actions: GameActions
  strokeTraffic: StrokeTrafficSnapshot
  isDescriber: boolean
  isGuesser: boolean
  isFFA: boolean
  youName: string
  describerName: string
  teamName: string
  remaining: number
  ruleKey: string
  onLeave: () => void
}) {
  const { t } = useTranslation()
  const banner = roundLabel(view, t)
  const entryText = view.turn?.entry?.text ?? ''
  const hasInHandEntry = Boolean(view.turn?.entry?.id)

  return (
    <section
      className={`flex min-h-full flex-col items-center gap-6 px-8 py-9 ${PLAY_GRADIENT}`}
    >
      {isDescriber ? (
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Pill className="bg-toy-red text-[15px] text-white">
            {youName
              ? t('flow.play.youDescribeNamed', { name: youName })
              : t('flow.play.youDescribeFFA')}
          </Pill>
          <PenaltyBadge count={view.turnPenaltyCount ?? 0} />
        </div>
      ) : (
        <Pill className="bg-toy-blue text-[17px] text-white">{banner}</Pill>
      )}
      <TurnHud hatSize={view.hatSize} turnScore={view.turnScore ?? 0} />
      <TimerDial
        size={isDescriber ? 200 : 280}
        seconds={remaining}
        stroke={isDescriber ? '#ff5a5f' : '#2ec27e'}
        totalSeconds={view.turnDurationSec}
      />
      {isDescriber && entryText && (
        <PlayEntryCard entryText={entryText} size="compact" />
      )}
      {!isDescriber && (
        <GuesserHeadlines
          youName={youName}
          describerName={describerName}
          teamName={teamName}
          isFFA={isFFA}
          isGuesser={isGuesser}
        />
      )}
      <DrawingBoard
        isDescriber={isDescriber}
        strokes={canvas.strokes}
        liveStroke={canvas.liveStroke}
        strokeTraffic={strokeTraffic}
        clearNonce={canvas.clearNonce}
        onStrokeStart={actions.strokeStart}
        onStrokePoints={actions.strokePoints}
        onStrokeEnd={actions.strokeEnd}
        onFill={actions.strokeFill}
        onUndo={actions.strokeUndo}
        onClear={actions.strokeClear}
        onRawSample={
          import.meta.env.DEV ? actions.recordStrokeBaselineSample : undefined
        }
      />
      {isDescriber && (
        <DrawingDescriberControls
          ruleHint={t(`${ruleKey}Hint`)}
          hasInHandEntry={hasInHandEntry}
          isFFA={isFFA}
          guessers={view.players.filter((player) => player.id !== view.youId)}
          onGotIt={() => {
            actions.gotIt()
          }}
          onCredit={(guesserId) => {
            actions.gotIt(guesserId)
          }}
          onPenalty={() => {
            actions.penalty()
          }}
        />
      )}
      <PlayLeaveButton onLeave={onLeave} />
    </section>
  )
}
