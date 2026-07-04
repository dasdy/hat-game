import { useTranslation } from 'react-i18next'
import TimerDial from '../../components/TimerDial'
import { Pill } from '../../ui/primitives'
import type { CanvasView } from '../connection'
import type { GameView } from '../gameView'
import DrawingBoard from '../DrawingBoard'
import type { StrokeTrafficSnapshot } from '../../drawing/strokeTraffic'
import type { GameActions } from '../useGame'
import DrawingDescriberControls from './DrawingDescriberControls'
import GuesserHeadlines from './GuesserHeadlines'
import PlayEntryCard from './PlayEntryCard'
import PlayLeaveButton from './PlayLeaveButton'
import { PenaltyBadge, TurnHud } from './PlayTurnHud'
import { PLAY_GRADIENT, roundLabel, ruleHintKey } from './playUtils'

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
  const timerStroke = isDescriber ? '#ff5a5f' : '#2ec27e'

  // The drawing turn is a two-pane workspace on desktop (status rail + canvas hero) and a
  // canvas-first stack on mobile, so the timer and the canvas are always visible together. A
  // single DrawingBoard instance is reflowed via a CSS grid (desktop) / flex column (mobile)
  // rather than duplicated, which keeps the live canvas state intact. The grid is `items-start` so
  // the rail rows hug the top; the canvas column opts back into `self-stretch` (below) so it fills
  // its row span instead of collapsing to a content-height strip.
  const roleHeader = isDescriber ? (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <Pill className="bg-toy-red text-[15px] text-white">
        {youName
          ? t('flow.play.youDescribeNamed', { name: youName })
          : t('flow.play.youDescribeFFA')}
      </Pill>
      <PenaltyBadge
        count={view.turnPenaltyCount ?? 0}
        penaltyMode={view.penaltyMode}
      />
    </div>
  ) : (
    <Pill className="bg-toy-blue text-center text-[15px] text-white lg:text-[17px]">
      {banner}
    </Pill>
  )

  const focusPanel =
    isDescriber && entryText ? (
      <PlayEntryCard entryText={entryText} size="compact" />
    ) : !isDescriber ? (
      <GuesserHeadlines
        youName={youName}
        describerName={describerName}
        teamName={teamName}
        isFFA={isFFA}
        isGuesser={isGuesser}
      />
    ) : null

  return (
    <section
      className={`flex min-h-full flex-col items-center gap-4 px-4 py-4 lg:grid lg:h-full lg:grid-cols-[320px_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)] lg:items-start lg:gap-x-8 lg:gap-y-4 lg:overflow-hidden lg:px-8 lg:py-6 ${PLAY_GRADIENT}`}
    >
      <div className="flex shrink-0 flex-col items-center gap-3 lg:col-start-1 lg:row-start-1 lg:gap-4">
        {roleHeader}
        <TurnHud hatSize={view.hatSize} turnScore={view.turnScore ?? 0} />
        <div className="flex w-full items-center justify-center gap-4 lg:flex-col lg:gap-4">
          <div className="shrink-0 lg:hidden">
            <TimerDial
              size={96}
              seconds={remaining}
              stroke={timerStroke}
              totalSeconds={view.turnDurationSec}
            />
          </div>
          <div className="hidden shrink-0 lg:block">
            <TimerDial
              size={isDescriber ? 150 : 180}
              seconds={remaining}
              stroke={timerStroke}
              totalSeconds={view.turnDurationSec}
            />
          </div>
          {focusPanel}
        </div>
      </div>

      <div className="flex w-full max-w-xl flex-col lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:min-h-0 lg:max-w-none lg:self-stretch">
        <DrawingBoard
          fill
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
      </div>

      <div className="flex shrink-0 flex-col items-center gap-4 lg:col-start-1 lg:row-start-2 lg:justify-center">
        {isDescriber && (
          <DrawingDescriberControls
            ruleHint={t(ruleHintKey(ruleKey))}
            hasInHandEntry={hasInHandEntry}
            isFFA={isFFA}
            guessers={view.players.filter((player) => player.id !== view.youId)}
            penaltyMode={view.penaltyMode}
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
      </div>
    </section>
  )
}
