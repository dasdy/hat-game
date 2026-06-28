import { useTranslation } from 'react-i18next'
import Centered from '../components/Centered'
import { emptyStrokeTrafficSnapshot } from '../drawing/strokeTraffic'
import type { CanvasView } from '../game/connection'
import FinishedView from '../game/FinishedView'
import LobbyView from '../game/LobbyView'
import PlayView from '../game/PlayView'
import SubmissionView from '../game/SubmissionView'
import { clearLocalGame } from './localGameStorage'
import { useLocalGame } from './useLocalGame'

const emptyCanvas: CanvasView = { strokes: [], liveStroke: null, clearNonce: 0 }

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
      <PlayView
        view={view}
        actions={actions}
        canvas={emptyCanvas}
        strokeTraffic={emptyStrokeTrafficSnapshot()}
        onLeave={onLeave}
      />
    )
  }

  if (view.stage === 'finished') {
    return (
      <FinishedView
        view={view}
        onLeave={() => {
          clearLocalGame()
          onLeave()
        }}
      />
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
