import { useTranslation } from 'react-i18next'
import Centered from '../components/Centered'
import { translateErrorCode } from '../i18n/translateApiError'
import { ChunkyButton } from '../ui/primitives'
import FinishedView from './FinishedView'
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
  const { status, view, errorCode, actions, canvas, strokeTraffic, takeOver } =
    useGame(gameId, nickname)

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
    return (
      <Centered>
        <p className="text-xl font-bold">{t('flow.lobby.ended')}</p>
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

  if (view?.stage === 'submission') {
    return <SubmissionView view={view} actions={actions} onLeave={onLeave} />
  }

  if (view?.stage === 'play') {
    return (
      <PlayView
        view={view}
        actions={actions}
        canvas={canvas}
        strokeTraffic={strokeTraffic}
        onLeave={onLeave}
      />
    )
  }

  if (view?.stage === 'finished') {
    return <FinishedView view={view} onLeave={onLeave} />
  }

  if (!view) {
    return (
      <Centered>
        <p className="text-xl font-bold">
          {t('flow.lobby.startBlockedWaiting')}
        </p>
      </Centered>
    )
  }

  return (
    <LobbyView
      joinCode={joinCode}
      link={link}
      status={status}
      view={view}
      actions={actions}
      onLeave={onLeave}
    />
  )
}
