import { useTranslation } from 'react-i18next'
import Centered from '../components/Centered'
import { emptyStrokeTrafficSnapshot } from '../drawing/strokeTraffic'
import FinishedView from '../game/FinishedView'
import LobbyView from '../game/LobbyView'
import PlayView from '../game/PlayView'
import SubmissionView from '../game/SubmissionView'
import { translateErrorCode } from '../i18n/translateApiError'
import DevPanel from '../dev/DevPanel'
import { clearLocalGame } from './localGameStorage'
import { useLocalGame } from './useLocalGame'

interface LocalGameRouterProps {
  hostNickname: string
  resume: boolean
  onLeave: () => void
  onDiscarded: () => void
}

/**
 * Routes Local game stages through the same views as online play (issues 14–15).
 */
export default function LocalGameRouter({
  hostNickname,
  resume,
  onLeave,
  onDiscarded,
}: LocalGameRouterProps) {
  const { t } = useTranslation()
  const { view, errorCode, actions, devActions, canvas } = useLocalGame(
    hostNickname,
    resume,
    onDiscarded,
  )

  if (!view) {
    return (
      <Centered>
        <p className="text-xl font-bold">
          {t('flow.lobby.startBlockedWaiting')}
        </p>
      </Centered>
    )
  }

  let stageView
  if (view.stage === 'submission') {
    stageView = (
      <SubmissionView view={view} actions={actions} onLeave={onLeave} />
    )
  } else if (view.stage === 'play') {
    stageView = (
      <PlayView
        view={view}
        actions={actions}
        canvas={canvas}
        strokeTraffic={emptyStrokeTrafficSnapshot()}
        onLeave={onLeave}
      />
    )
  } else if (view.stage === 'finished') {
    stageView = (
      <FinishedView
        view={view}
        onLeave={() => {
          clearLocalGame()
          onLeave()
        }}
      />
    )
  } else {
    stageView = (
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

  return (
    <>
      {errorCode && (
        <div
          role="alert"
          className="bg-toy-red/10 text-toy-red border-toy-red border-b-4 px-6 py-3 text-center text-base font-semibold"
        >
          {translateErrorCode(errorCode)}
        </div>
      )}
      {stageView}
      {import.meta.env.DEV && <DevPanel view={view} actions={devActions} />}
    </>
  )
}
