import { useTranslation } from 'react-i18next'
import TimerDial from '../../components/TimerDial'
import { Pill } from '../../ui/primitives'
import type { CanvasView } from '../connection'
import { currentTurnDurationSec, type GameView } from '../gameView'
import DrawingBoard from '../DrawingBoard'
import type { StrokeTrafficSnapshot } from '../../drawing/strokeTraffic'
import type { GameActions } from '../useGame'
import DrawingDescriberControls from './DrawingDescriberControls'
import GameInfoPanel from './GameInfoPanel'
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

  // Mobile: role header → canvas → controls (via `contents` wrapper + flex order). Desktop (lg+):
  // canvas left; timer rail + game info share one scrollable right column.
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
        compact
      />
    ) : null

  const timerSize = isDescriber ? 150 : 180

  const actionFooter = (
    <>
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
    </>
  )

  return (
    <section
      className={`flex min-h-full flex-col items-center gap-4 px-4 py-4 lg:grid lg:h-full lg:grid-cols-[minmax(0,1fr)_320px] lg:grid-rows-[minmax(0,1fr)] lg:items-stretch lg:gap-x-8 lg:overflow-hidden lg:px-8 lg:py-6 ${PLAY_GRADIENT}`}
    >
      <div className="contents lg:col-start-2 lg:row-start-1 lg:block lg:h-full lg:min-h-0 lg:overflow-y-auto lg:py-2">
        <div className="order-1 flex w-full max-w-xl shrink-0 flex-col items-center gap-3 lg:max-w-none">
          {roleHeader}
          <TurnHud turnScore={view.turnScore ?? 0} />
          <div className="flex w-full flex-col items-center gap-4">
            <div className="shrink-0 lg:hidden">
              <TimerDial
                size={96}
                seconds={remaining}
                stroke={timerStroke}
                totalSeconds={currentTurnDurationSec(view)}
              />
            </div>
            <div className="hidden shrink-0 lg:block">
              <TimerDial
                size={timerSize}
                seconds={remaining}
                stroke={timerStroke}
                totalSeconds={currentTurnDurationSec(view)}
              />
            </div>
            {focusPanel}
          </div>
        </div>

        <div className="order-3 mt-4 flex w-full max-w-xl shrink-0 flex-col items-center gap-4 lg:mt-6 lg:max-w-none">
          {actionFooter}
        </div>

        <aside className="border-ink order-4 hidden w-full border-t-[5px] bg-white lg:block">
          <GameInfoPanel view={view} />
        </aside>
      </div>

      <div className="order-2 flex w-full max-w-xl flex-col lg:col-start-1 lg:row-start-1 lg:min-h-0 lg:max-w-none lg:self-stretch">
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
    </section>
  )
}
