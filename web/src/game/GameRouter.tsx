import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { resolveCode } from '../api'
import Centered from '../components/Centered'
import DevPanel from '../dev/DevPanel'
import {
  translateApiError,
  translateErrorCode,
} from '../i18n/translateApiError'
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
  inlineError,
  onDismissError,
  children,
}: {
  showBanner: boolean
  joinCode: string
  commandBlocked: boolean
  onRetry: () => void
  view: GameView
  devActions: DevActions
  inlineError: string | null
  onDismissError: () => void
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
      {inlineError && (
        <div
          role="alert"
          className="bg-toy-red/10 text-toy-red flex items-center justify-between gap-3 px-4 py-2 text-sm font-bold"
        >
          <span>{translateErrorCode(inlineError)}</span>
          <button
            type="button"
            className="underline opacity-70 hover:opacity-100"
            onClick={onDismissError}
          >
            ×
          </button>
        </div>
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
    clearError,
  } = useGame(gameId, nickname)
  const [retryBusy, setRetryBusy] = useState(false)
  const [retryError, setRetryError] = useState<string | null>(null)

  const connectionOffline = !isOnline(status)
  const showBanner = isReconnecting(status, view)
  const inlineError = status === 'joined' ? errorCode : null

  async function handleFatalRetry() {
    setRetryBusy(true)
    setRetryError(null)
    try {
      await resolveCode(joinCode)
      retryConnection()
    } catch (err) {
      setRetryError(translateApiError(err))
    } finally {
      setRetryBusy(false)
    }
  }

  if (status === 'error') {
    return (
      <Centered>
        <p role="alert" className="text-toy-red text-xl font-bold">
          {retryError ?? translateErrorCode(errorCode ?? 'unknown')}
        </p>
        <ChunkyButton
          variant="green"
          className="py-3"
          disabled={retryBusy}
          onClick={() => void handleFatalRetry()}
        >
          {t('flow.connection.retry')}
        </ChunkyButton>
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

  const shell = (children: ReactNode) =>
    view ? (
      <GameStageShell
        showBanner={showBanner}
        joinCode={joinCode}
        commandBlocked={commandBlocked}
        onRetry={retryConnection}
        view={view}
        devActions={devActions}
        inlineError={inlineError}
        onDismissError={clearError}
      >
        {children}
      </GameStageShell>
    ) : null

  if (view?.stage === 'submission') {
    return shell(
      <SubmissionView
        view={view}
        actions={actions}
        connectionOffline={connectionOffline}
        onLeave={onLeave}
      />,
    )
  }

  if (view?.stage === 'play') {
    return shell(
      <PlayView
        view={view}
        actions={actions}
        canvas={canvas}
        strokeTraffic={strokeTraffic}
        connectionOffline={connectionOffline}
        onLeave={onLeave}
      />,
    )
  }

  if (view?.stage === 'finished') {
    return shell(<FinishedView view={view} onLeave={onLeave} />)
  }

  if (!view) {
    return (
      <Centered>
        <p className="text-xl font-bold">{t('flow.connection.joining')}</p>
      </Centered>
    )
  }

  return shell(
    <LobbyView
      joinCode={joinCode}
      link={link}
      status={status}
      view={view}
      actions={actions}
      connectionOffline={connectionOffline}
      onLeave={onLeave}
    />,
  )
}
