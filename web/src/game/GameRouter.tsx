import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import Centered from '../components/Centered'
import DevPanel from '../dev/DevPanel'
import { translateErrorCode } from '../i18n/translateApiError'
import { ChunkyButton } from '../ui/primitives'
import ConnectionBanner from './ConnectionBanner'
import { isOnline, isReconnecting } from './connectionUx'
import type { DevActions } from './devActions'
import FinishedView from './FinishedView'
import type { GameView } from './gameView'
import LobbyView from './LobbyView'
import PlayView from './PlayView'
import SubmissionView from './SubmissionView'
import { useGame } from './useGame'

interface GameRouterProps {
  gameId: string
  joinCode: string
  link: string
  nickname: string
  onLeave: () => void
}

function GameStageShell({
  showBanner,
  joinCode,
  commandBlocked,
  onRetry,
  view,
  devActions,
  children,
}: {
  showBanner: boolean
  joinCode: string
  commandBlocked: boolean
  onRetry: () => void
  view: GameView
  devActions: DevActions
  children: ReactNode
}) {
  return (
    <>
      {showBanner && (
        <ConnectionBanner
          joinCode={joinCode}
          commandBlocked={commandBlocked}
          onRetry={onRetry}
        />
      )}
      {children}
      {import.meta.env.DEV && <DevPanel view={view} actions={devActions} />}
    </>
  )
}

/**
 * GameRouter owns the WebSocket connection via useGame and routes by connection status and
 * game stage. The lobby screen renders only during Configuration; other stages get their own
 * views without tearing down the connection.
 */
export default function GameRouter({
  gameId,
  joinCode,
  link,
  nickname,
  onLeave,
}: GameRouterProps) {
  const { t } = useTranslation()
  const {
    status,
    view,
    errorCode,
    endedReason,
    commandBlocked,
    actions,
    devActions,
    canvas,
    strokeTraffic,
    takeOver,
    retryConnection,
  } = useGame(gameId, nickname)

  const connectionOffline = !isOnline(status)
  const showBanner = isReconnecting(status, view)

  if (status === 'error') {
    return (
      <Centered>
        <p role="alert" className="text-toy-red text-xl font-bold">
          {translateErrorCode(errorCode ?? 'unknown')}
        </p>
        <ChunkyButton variant="yellow" className="py-3" onClick={onLeave}>
          {t('flow.lobby.leave')}
        </ChunkyButton>
      </Centered>
    )
  }

  if (status === 'ended') {
    const endedMessage =
      endedReason === 'connectionLost'
        ? t('flow.connection.lost')
        : t('flow.lobby.ended')
    return (
      <Centered>
        <p className="text-xl font-bold">{endedMessage}</p>
        <ChunkyButton className="py-3" onClick={onLeave}>
          {t('flow.lobby.leave')}
        </ChunkyButton>
      </Centered>
    )
  }

  if (status === 'superseded') {
    return (
      <Centered>
        <p role="alert" className="text-xl font-bold">
          {t('flow.lobby.supersededTitle')}
        </p>
        <p className="text-base font-medium opacity-60">
          {t('flow.lobby.supersededBody')}
        </p>
        <ChunkyButton variant="green" className="py-3" onClick={takeOver}>
          {t('flow.lobby.supersededAction')}
        </ChunkyButton>
        <ChunkyButton variant="yellow" className="py-3" onClick={onLeave}>
          {t('flow.lobby.leave')}
        </ChunkyButton>
      </Centered>
    )
  }

  if (status === 'kicked') {
    return (
      <Centered>
        <p role="alert" className="text-xl font-bold">
          {t('flow.lobby.kickedTitle')}
        </p>
        <p className="text-base font-medium opacity-60">
          {t('flow.lobby.kickedBody')}
        </p>
        <ChunkyButton variant="yellow" className="py-3" onClick={onLeave}>
          {t('flow.lobby.leave')}
        </ChunkyButton>
      </Centered>
    )
  }

  if (view?.stage === 'submission') {
    return (
      <GameStageShell
        showBanner={showBanner}
        joinCode={joinCode}
        commandBlocked={commandBlocked}
        onRetry={retryConnection}
        view={view}
        devActions={devActions}
      >
        <SubmissionView
          view={view}
          actions={actions}
          connectionOffline={connectionOffline}
          onLeave={onLeave}
        />
      </GameStageShell>
    )
  }

  if (view?.stage === 'play') {
    return (
      <GameStageShell
        showBanner={showBanner}
        joinCode={joinCode}
        commandBlocked={commandBlocked}
        onRetry={retryConnection}
        view={view}
        devActions={devActions}
      >
        <PlayView
          view={view}
          actions={actions}
          canvas={canvas}
          strokeTraffic={strokeTraffic}
          connectionOffline={connectionOffline}
          onLeave={onLeave}
        />
      </GameStageShell>
    )
  }

  if (view?.stage === 'finished') {
    return (
      <GameStageShell
        showBanner={showBanner}
        joinCode={joinCode}
        commandBlocked={commandBlocked}
        onRetry={retryConnection}
        view={view}
        devActions={devActions}
      >
        <FinishedView view={view} onLeave={onLeave} />
      </GameStageShell>
    )
  }

  if (!view) {
    return (
      <Centered>
        <p className="text-xl font-bold">{t('flow.connection.joining')}</p>
      </Centered>
    )
  }

  return (
    <GameStageShell
      showBanner={showBanner}
      joinCode={joinCode}
      commandBlocked={commandBlocked}
      onRetry={retryConnection}
      view={view}
      devActions={devActions}
    >
      <LobbyView
        joinCode={joinCode}
        link={link}
        status={status}
        view={view}
        actions={actions}
        connectionOffline={connectionOffline}
        onLeave={onLeave}
      />
    </GameStageShell>
  )
}
