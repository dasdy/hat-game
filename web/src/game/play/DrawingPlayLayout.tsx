import { useTranslation } from 'react-i18next'
import TimerDial from '../../components/TimerDial'
import { LG_QUERY, useMediaQuery } from '../../ui/useMediaQuery'
import type { CanvasView } from '../connection'
import { currentTurnDurationSec, type GameView } from '../gameView'
import DrawingBoard from '../DrawingBoard'
import type { StrokeTrafficSnapshot } from '../../drawing/strokeTraffic'
import type { GameActions } from '../useGame'
import DescriberDockActions from './DescriberDockActions'
import GameInfoDrawer from './GameInfoDrawer'
import { PlayDock, PlayTopBar } from './PlayChrome'
import GuesserHeadlines from './GuesserHeadlines'
import PlayEntryCard from './PlayEntryCard'
import PlayLeaveButton from './PlayLeaveButton'
import { TurnTally } from './PlayTurnHud'
import { PLAY_GRADIENT } from './playUtils'

/**
 * The Round 2 drawing Turn, Drawing layout A ("easel"). Both widths open with the play top bar
 * (Round, Hat count, language). On lg+ the rest is three columns with one job each: the tool rail
 * hugging the canvas, the full-height canvas, and the Turn rail that reads top to bottom (clock,
 * Entry, then Got it and Discard where the hand already rests). On a phone the whole Turn fits one
 * screen with no scroll: the timer and Entry header, the canvas with its one-row tool dock, and the
 * play dock with Got it, Discard and Game info right under it.
 *
 * This screen owns its chrome (PlayView does not wrap it in PlayFrame): there is no lg+ info
 * sidebar, so Game info opens as a drawer at every width.
 */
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
  actionsDisabled = false,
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
  actionsDisabled?: boolean
  onLeave: () => void
}) {
  const { t } = useTranslation()
  const wide = useMediaQuery(LG_QUERY)
  const entryText = view.turn?.entry?.text ?? ''
  const hasInHandEntry = Boolean(view.turn?.entry?.id)
  const totalSeconds = currentTurnDurationSec(view)

  const dial = (size: number) => (
    <TimerDial
      size={size}
      seconds={remaining}
      stroke="#2ec27e"
      totalSeconds={totalSeconds}
    />
  )

  const board = (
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
  )

  const describerActions = isDescriber && (
    <DescriberDockActions
      hasInHandEntry={hasInHandEntry}
      isFFA={isFFA}
      guessers={view.players.filter((player) => player.id !== view.youId)}
      penaltyMode={view.penaltyMode}
      showHint={wide}
      actionsDisabled={actionsDisabled}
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
  )

  const guesserHeadlines = (
    <GuesserHeadlines
      youName={youName}
      describerName={describerName}
      teamName={teamName}
      isFFA={isFFA}
      isGuesser={isGuesser}
      compact
    />
  )

  // The phone header has no room for the HUD pills, so the Describer's running Turn score and
  // discard/penalty tally ride in one short line beside Leave.
  const turnScore = view.turnScore ?? 0
  const penaltyCount = view.turnPenaltyCount ?? 0
  const turnTally = [
    t('flow.play.turnScore', {
      score: turnScore >= 0 ? `+${String(turnScore)}` : String(turnScore),
    }),
    penaltyCount > 0 &&
      t(
        view.penaltyMode === 'easy'
          ? 'flow.play.discardBadge'
          : 'flow.play.penaltyBadge',
        { count: penaltyCount },
      ),
  ]
    .filter(Boolean)
    .join(' · ')

  if (!wide) {
    return (
      <section
        className={`flex h-full flex-col overflow-hidden ${PLAY_GRADIENT}`}
      >
        <PlayTopBar view={view} />
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 px-3 pt-2.5 pb-3">
          <div className="flex shrink-0 items-center justify-between gap-2">
            {isDescriber ? (
              <span className="text-sm font-bold whitespace-nowrap tabular-nums">
                {turnTally}
              </span>
            ) : (
              <span />
            )}
            <PlayLeaveButton onLeave={onLeave} className="text-sm" />
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <div className="shrink-0">{dial(64)}</div>
            {isDescriber ? (
              entryText ? (
                <PlayEntryCard
                  entryText={entryText}
                  size="inline"
                  verb="draw"
                />
              ) : null
            ) : (
              <div className="min-w-0 flex-1">{guesserHeadlines}</div>
            )}
          </div>
          <div className="flex min-h-0 flex-1 flex-col">{board}</div>
        </div>
        <PlayDock view={view} infoAllWidths>
          {describerActions || undefined}
        </PlayDock>
      </section>
    )
  }

  return (
    <section
      className={`grid h-full grid-cols-[minmax(0,1fr)_300px] grid-rows-[auto_minmax(0,1fr)] gap-x-6 gap-y-5 overflow-hidden px-6 pb-6 ${PLAY_GRADIENT}`}
    >
      <div className="col-span-2 -mx-6">
        <PlayTopBar view={view} />
      </div>
      <div className="flex min-h-0">{board}</div>

      <aside className="-mr-5 -ml-3 flex min-h-0 flex-col gap-4 overflow-y-auto pr-5 pb-2 pl-3">
        {isDescriber ? (
          <>
            <div className="flex items-center gap-4">
              <div className="shrink-0">{dial(120)}</div>
              <div className="flex min-w-0 flex-col items-start gap-2">
                <TurnTally
                  turnScore={turnScore}
                  penaltyCount={penaltyCount}
                  penaltyMode={view.penaltyMode}
                  stacked
                />
                <div className="text-ink-muted text-sm font-semibold">
                  {youName
                    ? t('flow.play.youDescribeNamed', { name: youName })
                    : t('flow.play.youDescribeFFA')}
                  {!isFFA && teamName ? ` · ${teamName}` : ''}
                </div>
              </div>
            </div>
            {entryText && (
              <PlayEntryCard entryText={entryText} size="compact" verb="draw" />
            )}
          </>
        ) : (
          <div className="flex flex-col items-center gap-4">
            {dial(150)}
            {guesserHeadlines}
          </div>
        )}
        <div className="flex-1" />
        {describerActions && (
          <div className="flex flex-col items-center">{describerActions}</div>
        )}
        <div className="flex items-center gap-3">
          <GameInfoDrawer view={view} trigger="pill" allWidths />
          <PlayLeaveButton onLeave={onLeave} className="" />
        </div>
      </aside>
    </section>
  )
}
