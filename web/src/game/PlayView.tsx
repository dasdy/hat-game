import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import Centered from '../components/Centered'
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
import GameInfoDrawer from './play/GameInfoDrawer'
import GameInfoPanel from './play/GameInfoPanel'
import GuesserPlayLayout from './play/GuesserPlayLayout'
import HatCountPill from './play/HatCountPill'
import IntermissionBoard from './play/IntermissionBoard'
import TurnChangeover from './play/TurnChangeover'
import {
  roundLabel,
  ruleHintKey,
  ruleKeyForView,
  useCountdown,
} from './play/playUtils'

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
 * Extension points: Penalty → play/DescriberActions; Turn recap → TurnRecapView (early return below).
 */
export default function PlayView(props: PlayViewProps) {
  // The drawing easel (Drawing layout A) and the Turn changeover (Team switch layout A) render
  // their own Hat count and info button, so the global pill, the floating info button, and the
  // inline sidebar all step aside for them.
  const ownsChrome =
    isDrawingInProgress(props.view) || playRoute(props.view) === 'awaitingStart'

  return (
    <>
      <PlayWithInlineInfo view={props.view} skipInlineInfo={ownsChrome}>
        <PlayViewBody {...props} />
      </PlayWithInlineInfo>
      {!ownsChrome && (
        <>
          <HatCountPill view={props.view} />
          <GameInfoDrawer
            view={props.view}
            initialOpen={props.initialInfoOpen}
          />
        </>
      )}
    </>
  )
}

function isDrawingInProgress(view: GameView): boolean {
  const turn = view.turn
  return (
    view.round2Mode === 'drawing' &&
    view.round === 2 &&
    turn?.phase === 'inProgress'
  )
}

function PlayWithInlineInfo({
  view,
  skipInlineInfo,
  children,
}: {
  view: GameView
  skipInlineInfo: boolean
  children: React.ReactNode
}) {
  if (skipInlineInfo) {
    return children
  }

  return (
    <div className="flex min-h-full w-full">
      <div className="min-w-0 flex-1">{children}</div>
      <aside className="border-ink hidden shrink-0 flex-col overflow-y-auto border-l-[5px] bg-white lg:flex lg:w-[300px]">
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
      return (
        <Centered>
          <p className="text-xl font-bold">{t('flow.play.loading')}</p>
        </Centered>
      )
    }
    return (
      <IntermissionBoard
        view={view}
        deadline={intermissionDeadline}
        actionsDisabled={connectionOffline}
        onStartNextRound={actions.startNextRound}
      />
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
      <TurnRecapView
        view={view}
        actions={actions}
        isDescriber={isDescriber}
        actionsDisabled={connectionOffline}
        onLeave={onLeave}
      />
    )
  }

  if (route === 'loading' || !turn) {
    return (
      <Centered>
        <p className="text-xl font-bold">{t('flow.play.loading')}</p>
      </Centered>
    )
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
          actionLabel={t('flow.play.startTurn')}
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
      <DescriberPlayLayout
        youName={youName}
        teamName={activeTeam?.name ?? ''}
        isFFA={isFFA}
        roundLabel={roundLabel(view, t)}
        remaining={remaining}
        totalSeconds={currentTurnDurationSec(view)}
        entryText={turn.entry?.text ?? ''}
        hasInHandEntry={hasInHandEntry}
        ruleHint={t(ruleHintKey(ruleKey))}
        guessers={view.players.filter((player) => player.id !== youId)}
        penaltyCount={view.turnPenaltyCount ?? 0}
        penaltyMode={view.penaltyMode}
        turnScore={view.turnScore ?? 0}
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
        onLeave={onLeave}
      />
    )
  }

  return (
    <GuesserPlayLayout
      view={view}
      youName={youName}
      describerName={describerName}
      teamName={activeTeam?.name ?? ''}
      isFFA={isFFA}
      isGuesser={isGuesser}
      remaining={remaining}
      roundLabel={roundLabel(view, t)}
      onLeave={onLeave}
    />
  )
}
