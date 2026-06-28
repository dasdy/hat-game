import { useTranslation } from 'react-i18next'
import Centered from '../components/Centered'
import LobbyView from '../game/LobbyView'
import SubmissionView from '../game/SubmissionView'
import { useLocalGame } from './useLocalGame'

interface LocalGameRouterProps {
  hostNickname: string
  resume: boolean
  onLeave: () => void
  onDiscarded: () => void
}

/**
 * Routes Local game stages through the same Configuration / Submission views as online play.
 */
export default function LocalGameRouter({
  hostNickname,
  resume,
  onLeave,
  onDiscarded,
}: LocalGameRouterProps) {
  const { t } = useTranslation()
  const { view, actions } = useLocalGame(hostNickname, resume, onDiscarded)

  if (!view) {
    return (
      <Centered>
        <p className="text-xl font-bold">
          {t('flow.lobby.startBlockedWaiting')}
        </p>
      </Centered>
    )
  }

  if (view.stage === 'submission') {
    return <SubmissionView view={view} actions={actions} onLeave={onLeave} />
  }

  if (view.stage === 'play') {
    return (
      <Centered>
        <p className="text-xl font-bold">{t('flow.local.playPlaceholder')}</p>
        <p className="mt-2 text-base opacity-60">
          {t('flow.local.playPlaceholderHint', { count: view.hatSize })}
        </p>
        <button
          type="button"
          onClick={onLeave}
          className="mt-6 text-base font-semibold underline opacity-60"
        >
          {t('flow.lobby.leave')}
        </button>
      </Centered>
    )
  }

  return (
    <LobbyView
      mode="local"
      joinCode=""
      link=""
      status="joined"
      view={view}
      actions={actions}
      onLeave={onLeave}
    />
  )
}
