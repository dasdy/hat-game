import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import SystemScreen from '../components/SystemScreen'
import type { CanvasView } from './connection'
import { currentTurnDurationSec, type GameView } from './gameView'
import HandoffPrompt from './HandoffPrompt'
import { activeUnitColor } from './scoreUnits'
import TurnRecapView from './TurnRecapView'
import { playRoute } from './playPhase'
import type { StrokeTrafficSnapshot } from '../drawing/strokeTraffic'
import type { GameActions } from './useGame'
import AwaitingStartPanel from './play/AwaitingStartPanel'
import DescriberPlayLayout from './play/DescriberPlayLayout'
import DrawingPlayLayout from './play/DrawingPlayLayout'
import DescriberDockActions from './play/DescriberDockActions'
import GameInfoPanel from './play/GameInfoPanel'
import GuesserPlayLayout from './play/GuesserPlayLayout'
import { PlayDock, PlayTopBar } from './play/PlayChrome'
import IntermissionBoard from './play/IntermissionBoard'
import TurnChangeover from './play/TurnChangeover'
import TurnClockAnnouncer from './play/TurnClockAnnouncer'
import { ruleHintKey, ruleKeyForView, useCountdown } from './play/playUtils'

interface PlayViewProps {
  view: GameView
  actions: GameActions
  canvas: CanvasView
  strokeTraffic: StrokeTrafficSnapshot
  connectionOffline?: boolean
  onLeave: () => void
  /** Dev-only: open the info drawer on mount so the screenshot gallery can surface it. */
  initialInfoOpen?: boolean
}

/**
 * PlayView renders the play loop: one Turn at a time, plus the between-Rounds scoreboard
 * intermission (issue 06). The server drives the Turn and the Round clock; this view only renders
 * the role-scoped state — the Describer sees the in-hand Entry and "Got it", guessers and watchers
 * see the countdown and who is describing — never the Entry (ADR 0002).
 *
 * Extension points: Penalty → play/DescriberActions (docked by PlayFrame); Turn recap → TurnRecapView (early return below).
 */
export default function PlayView(props: PlayViewProps) {
  return (
    <>
      <TurnClockAnnouncer view={props.view} />
      <PlayViewBody {...props} />
    </>
  )
}

/**
 * PlayFrame is the chrome of every play screen that does not own its own: the top bar (Round, Hat
 * count, language), the content, and the bottom dock (the screen's actions plus Game info). On lg+
 * Game info is also shown inline as a sidebar, so the dock keeps only the actions there. The
 * drawing easel and the Turn changeover (layouts A) render their own chrome and skip this frame.
 */
function PlayFrame({
  view,
  dock,
  initialInfoOpen,
  children,
}: {
  view: GameView
  dock?: React.ReactNode
  initialInfoOpen?: boolean
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-full w-full">
      <div className="flex min-w-0 flex-1 flex-col">
        <PlayTopBar view={view} />
        {/* The screen's own root fills whatever the bars leave. */}
        <div className="flex flex-1 flex-col *:flex-1">{children}</div>
        <PlayDock view={view} initialInfoOpen={initialInfoOpen}>
          {dock}
        </PlayDock>
      </div>
      <aside className="border-ink hidden shrink-0 flex-col overflow-y-auto border-l-[5px] bg-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[300px]">
        <GameInfoPanel view={view} />
      </aside>
    </div>
  )
}

function PlayViewBody({
  view,
  actions,
  canvas,
  strokeTraffic,
  connectionOffline = false,
  onLeave,
  initialInfoOpen,
}: PlayViewProps) {
  const { t } = useTranslation()
  const youId = view.youId
  const turn = view.turn
  const route = playRoute(view)
  const remaining = useCountdown(
    route === 'inProgress' ? turn?.deadline : undefined,
    view.clockOffsetMs,
  )
  // One pass over the roster per render instead of a fresh players.find per lookup below (issue 63).
  const playersById = useMemo(
    () => new Map(view.players.map((player) => [player.id, player])),
    [view.players],
  )
  const nicknameOf = (id: string) => playersById.get(id)?.nickname ?? ''

  if (route === 'intermission') {
    const intermissionDeadline = view.intermissionDeadline
    if (intermissionDeadline == null) {
      return <SystemScreen title={t('flow.play.loading')} />
    }
    return (
      <PlayFrame view={view} initialInfoOpen={initialInfoOpen}>
        <IntermissionBoard
          view={view}
          deadline={intermissionDeadline}
          actionsDisabled={connectionOffline}
          onStartNextRound={actions.startNextRound}
        />
      </PlayFrame>
    )
  }

  if (route === 'recap' && turn) {
    const isDescriber = turn.describerId === youId
    const describerName = nicknameOf(turn.describerId)
    const seatedIds = view.seatedPlayerIds
    const describerOnDevice =
      turn.describerId !== '' && seatedIds.includes(turn.describerId)
    const needsRecapHandoff =
      describerOnDevice && !isDescriber && view.turnRecap != null

    if (needsRecapHandoff) {
      return (
        <TurnChangeover view={view}>
          <HandoffPrompt
            playerName={describerName}
            actionLabel={t('flow.recap.confirmHandoff')}
            avatarColor={activeUnitColor(view)}
            onConfirm={() => {
              actions.activatePlayer(turn.describerId)
            }}
          />
        </TurnChangeover>
      )
    }

    return (
      <PlayFrame view={view} initialInfoOpen={initialInfoOpen}>
        <TurnRecapView
          view={view}
          actions={actions}
          isDescriber={isDescriber}
          actionsDisabled={connectionOffline}
          onLeave={onLeave}
        />
      </PlayFrame>
    )
  }

  if (route === 'loading' || !turn) {
    return <SystemScreen title={t('flow.play.loading')} />
  }

  const isDescriber = turn.describerId === youId
  const describerName = nicknameOf(turn.describerId)
  const ruleKey = ruleKeyForView(view)
  const seatedIds = view.seatedPlayerIds
  const describerOnDevice =
    turn.describerId !== '' && seatedIds.includes(turn.describerId)
  const needsDescriberHandoff =
    describerOnDevice &&
    turn.phase === 'awaitingStart' &&
    !isDescriber &&
    view.hatSize > 0

  if (needsDescriberHandoff) {
    return (
      <TurnChangeover view={view}>
        <HandoffPrompt
          playerName={describerName}
          actionLabel={t('flow.play.handoffStart', { name: describerName })}
          avatarColor={activeUnitColor(view)}
          onConfirm={() => {
            actions.activatePlayer(turn.describerId)
          }}
        />
      </TurnChangeover>
    )
  }

  const isFFA = view.playFormat === 'freeForAll'
  const me = youId ? playersById.get(youId) : undefined
  const youName = me?.nickname ?? ''
  const myTeamId = me?.teamId ?? ''
  const onActiveTeam = myTeamId !== '' && myTeamId === turn.teamId
  const isGuesser = isFFA ? !isDescriber : onActiveTeam && !isDescriber
  const activeTeam = view.teams.find((team) => team.id === turn.teamId)
  const isDrawing =
    view.round2Mode === 'drawing' &&
    view.round === 2 &&
    turn.phase === 'inProgress'

  if (turn.phase === 'awaitingStart') {
    return (
      <AwaitingStartPanel
        view={view}
        isDescriber={isDescriber}
        describerName={describerName}
        teamName={activeTeam?.name ?? ''}
        isFFA={isFFA}
        actionsDisabled={connectionOffline}
        onStart={actions.startTurn}
        onLeave={onLeave}
      />
    )
  }

  if (isDrawing) {
    return (
      <DrawingPlayLayout
        view={view}
        canvas={canvas}
        actions={actions}
        strokeTraffic={strokeTraffic}
        isDescriber={isDescriber}
        isGuesser={isGuesser}
        isFFA={isFFA}
        youName={youName}
        describerName={describerName}
        teamName={activeTeam?.name ?? ''}
        remaining={remaining}
        actionsDisabled={connectionOffline}
        onLeave={onLeave}
      />
    )
  }

  if (isDescriber) {
    const hasInHandEntry = Boolean(turn.entry?.id)
    return (
      <PlayFrame
        view={view}
        initialInfoOpen={initialInfoOpen}
        dock={
          hasInHandEntry && (
            <DescriberDockActions
              hasInHandEntry
              isFFA={isFFA}
              guessers={view.players.filter((player) => player.id !== youId)}
              penaltyMode={view.penaltyMode}
              actionsDisabled={connectionOffline}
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
        }
      >
        <DescriberPlayLayout
          youName={youName}
          teamName={activeTeam?.name ?? ''}
          unitColor={activeUnitColor(view)}
          isFFA={isFFA}
          remaining={remaining}
          totalSeconds={currentTurnDurationSec(view)}
          entryText={turn.entry?.text ?? ''}
          hasInHandEntry={hasInHandEntry}
          ruleHint={t(ruleHintKey(ruleKey))}
          penaltyCount={view.turnPenaltyCount ?? 0}
          penaltyMode={view.penaltyMode}
          turnScore={view.turnScore ?? 0}
          onLeave={onLeave}
        />
      </PlayFrame>
    )
  }

  return (
    <PlayFrame view={view} initialInfoOpen={initialInfoOpen}>
      <GuesserPlayLayout
        view={view}
        youName={youName}
        describerName={describerName}
        teamName={activeTeam?.name ?? ''}
        isFFA={isFFA}
        isGuesser={isGuesser}
        remaining={remaining}
        onLeave={onLeave}
      />
    </PlayFrame>
  )
}
