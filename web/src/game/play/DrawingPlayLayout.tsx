import { useTranslation } from 'react-i18next'
import TimerDial from '../../components/TimerDial'
import { Pill } from '../../ui/primitives'
import { LG_QUERY, useMediaQuery } from '../../ui/useMediaQuery'
import type { CanvasView } from '../connection'
import { currentTurnDurationSec, type GameView } from '../gameView'
import DrawingBoard from '../DrawingBoard'
import type { StrokeTrafficSnapshot } from '../../drawing/strokeTraffic'
import type { GameActions } from '../useGame'
import DrawingDescriberControls from './DrawingDescriberControls'
import GameInfoDrawer from './GameInfoDrawer'
import GuesserHeadlines from './GuesserHeadlines'
import PlayEntryCard from './PlayEntryCard'
import PlayLeaveButton from './PlayLeaveButton'
import { PenaltyBadge, TurnHud } from './PlayTurnHud'
import { PLAY_GRADIENT, roundLabel } from './playUtils'

/**
 * The Round 2 drawing Turn, Drawing layout A ("easel"). On lg+ it is three columns with one job
 * each: the tool rail hugging the canvas, the full-height canvas, and the Turn rail that reads top
 * to bottom (clock, Entry, then Got it and Discard where the hand already rests). On a phone the
 * whole Turn fits one screen with no scroll: timer and Entry header, canvas, a one-row tool dock,
 * and the action row.
 *
 * This screen owns its chrome (PlayView mounts neither the global Hat pill nor the floating info
 * button for it): the Hat count rides on the canvas as a sticker, and Game info sits behind an
 * inline ⓘ button.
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
  const timerStroke = isDescriber ? '#ff5a5f' : '#2ec27e'
  const totalSeconds = currentTurnDurationSec(view)

  const dial = (size: number) => (
    <TimerDial
      size={size}
      seconds={remaining}
      stroke={timerStroke}
      totalSeconds={totalSeconds}
    />
  )

  const hatSticker = (
    <span className="border-ink rounded-full border-3 bg-white px-3 py-1 text-sm font-bold">
      {t('flow.play.hatLeft', { count: view.hatSize })}
    </span>
  )

  const board = (
    <DrawingBoard
      fill
      isDescriber={isDescriber}
      strokes={canvas.strokes}
      liveStroke={canvas.liveStroke}
      strokeTraffic={strokeTraffic}
      clearNonce={canvas.clearNonce}
      overlay={hatSticker}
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
    <DrawingDescriberControls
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
  // discard/penalty tally ride in one short line beside Game info.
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

  const infoAndLeave = (
    <div className="flex items-center gap-3">
      <GameInfoDrawer view={view} inline />
      <PlayLeaveButton onLeave={onLeave} className="" />
    </div>
  )

  if (!wide) {
    return (
      <section
        className={`flex h-full flex-col gap-2.5 overflow-hidden px-3 pt-3 pb-3 ${PLAY_GRADIENT}`}
      >
        {/* Leaves room on the right for the global language switcher. */}
        <div className="flex items-center justify-between gap-2 pr-20">
          {infoAndLeave}
          {isDescriber && (
            <span className="text-sm font-bold whitespace-nowrap tabular-nums">
              {turnTally}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <div className="shrink-0">{dial(64)}</div>
          {isDescriber ? (
            entryText ? (
              <PlayEntryCard entryText={entryText} size="inline" />
            ) : null
          ) : (
            <div className="min-w-0 flex-1">{guesserHeadlines}</div>
          )}
        </div>
        <div className="flex min-h-0 flex-1 flex-col">{board}</div>
        {describerActions && <div className="shrink-0">{describerActions}</div>}
      </section>
    )
  }

  return (
    <section
      className={`grid h-full grid-cols-[minmax(0,1fr)_300px] gap-6 overflow-hidden px-6 pt-14 pb-6 ${PLAY_GRADIENT}`}
    >
      <div className="flex min-h-0">{board}</div>

      <aside className="-mr-5 -ml-3 flex min-h-0 flex-col gap-4 overflow-y-auto pr-5 pb-2 pl-3">
        {isDescriber ? (
          <>
            <div className="flex items-center gap-4">
              <div className="shrink-0">{dial(120)}</div>
              <div className="flex min-w-0 flex-col items-start gap-2">
                <TurnHud turnScore={view.turnScore ?? 0} />
                <PenaltyBadge
                  count={view.turnPenaltyCount ?? 0}
                  penaltyMode={view.penaltyMode}
                />
                <div className="text-sm font-semibold opacity-60">
                  {youName
                    ? t('flow.play.youDescribeNamed', { name: youName })
                    : t('flow.play.youDescribeFFA')}
                  {!isFFA && teamName ? ` · ${teamName}` : ''}
                </div>
              </div>
            </div>
            {entryText && (
              <PlayEntryCard entryText={entryText} size="compact" />
            )}
          </>
        ) : (
          <div className="flex flex-col items-center gap-4">
            <Pill className="bg-toy-blue text-ink text-center text-[15px]">
              {roundLabel(view, t)}
            </Pill>
            {dial(150)}
            {guesserHeadlines}
          </div>
        )}
        <div className="flex-1" />
        {describerActions && (
          <div className="flex flex-col items-center">{describerActions}</div>
        )}
        {infoAndLeave}
      </aside>
    </section>
  )
}
