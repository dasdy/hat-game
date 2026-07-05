import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import LanguageSwitcher from '../components/LanguageSwitcher'
import FinishedView from '../game/FinishedView'
import HandoffSplash from '../game/HandoffSplash'
import LobbyView from '../game/LobbyView'
import NicknameView from '../game/NicknameView'
import PlayView from '../game/PlayView'
import SplashView from '../game/SplashView'
import SubmissionView from '../game/SubmissionView'
import i18n from '../i18n'
import { SCREENSHOTS_PATH } from '../devRoutes'
import {
  emptyCanvas,
  emptyStrokeTraffic,
  finishedView,
  intermissionView,
  isScreenshotId,
  joinCode,
  lobbyStatus,
  lobbyView,
  noopActions,
  noopCallback,
  playDescriberView,
  playDrawingView,
  playGuesserView,
  playHandoffView,
  sampleCanvas,
  shareLink,
  submissionView,
  type ScreenshotId,
} from './fixtures'

function screenIdFromPath(pathname: string): ScreenshotId | null {
  const prefix = `${SCREENSHOTS_PATH}/`
  if (!pathname.startsWith(prefix)) {
    return null
  }
  const id = pathname.slice(prefix.length).split('/')[0] ?? ''
  return isScreenshotId(id) ? id : null
}

function ScreenshotScreen({ id }: { id: ScreenshotId }) {
  switch (id) {
    case 'splash':
      return (
        <SplashView
          busy={false}
          error={null}
          hasResumableGame={false}
          onCreate={noopCallback}
          onJoin={noopCallback}
          onPlayLocal={noopCallback}
          onResumeLocal={noopCallback}
          onAbandonResumableGame={noopCallback}
        />
      )
    case 'splash-resume':
      return (
        <SplashView
          busy={false}
          error={null}
          hasResumableGame={true}
          onCreate={noopCallback}
          onJoin={noopCallback}
          onPlayLocal={noopCallback}
          onResumeLocal={noopCallback}
          onAbandonResumableGame={noopCallback}
        />
      )
    case 'nickname':
      return (
        <NicknameView
          joinCode={joinCode}
          initialNickname="Mara"
          onConfirm={noopCallback}
          onBack={noopCallback}
        />
      )
    case 'lobby':
      return (
        <LobbyView
          joinCode={joinCode}
          link={shareLink}
          status={lobbyStatus}
          view={lobbyView}
          actions={noopActions}
          onLeave={noopCallback}
        />
      )
    case 'local-lobby':
      return (
        <LobbyView
          mode="local"
          joinCode=""
          link=""
          status={lobbyStatus}
          view={lobbyView}
          actions={noopActions}
          onLeave={noopCallback}
        />
      )
    case 'submission':
      return (
        <SubmissionView
          view={submissionView}
          actions={noopActions}
          onLeave={noopCallback}
        />
      )
    case 'play-describer':
      return (
        <PlayView
          view={playDescriberView}
          actions={noopActions}
          canvas={emptyCanvas}
          strokeTraffic={emptyStrokeTraffic}
          onLeave={noopCallback}
        />
      )
    case 'play-guesser':
      return (
        <PlayView
          view={playGuesserView}
          actions={noopActions}
          canvas={emptyCanvas}
          strokeTraffic={emptyStrokeTraffic}
          onLeave={noopCallback}
        />
      )
    case 'play-drawing':
      return (
        <PlayView
          view={playDrawingView}
          actions={noopActions}
          canvas={sampleCanvas}
          strokeTraffic={emptyStrokeTraffic}
          onLeave={noopCallback}
        />
      )
    case 'intermission':
      return (
        <PlayView
          view={intermissionView}
          actions={noopActions}
          canvas={emptyCanvas}
          strokeTraffic={emptyStrokeTraffic}
          onLeave={noopCallback}
        />
      )
    case 'handoff':
      return (
        <HandoffSplash
          playerName="Theo"
          context="Write your entries (5 each)"
          onConfirm={noopCallback}
        />
      )
    case 'play-handoff':
      return (
        <PlayView
          view={playHandoffView}
          actions={noopActions}
          canvas={emptyCanvas}
          strokeTraffic={emptyStrokeTraffic}
          onLeave={noopCallback}
        />
      )
    case 'play-info':
      // Describer play screen with the info drawer opened, so a reference screenshot surfaces
      // the frozen settings, roster, Hat count, and guessed-this-Turn list (issues 72/73/74).
      return (
        <PlayView
          view={playDescriberView}
          actions={noopActions}
          canvas={emptyCanvas}
          strokeTraffic={emptyStrokeTraffic}
          onLeave={noopCallback}
          initialInfoOpen
        />
      )
    case 'finished':
      return <FinishedView view={finishedView} onLeave={noopCallback} />
  }
}

export default function ScreenshotGallery() {
  const { t } = useTranslation()
  const screenId = screenIdFromPath(window.location.pathname)

  useEffect(() => {
    void i18n.changeLanguage('en')
  }, [])

  return (
    <div
      className="bg-cream text-ink relative h-screen w-full overflow-auto"
      data-screenshot-ready={screenId ? '' : undefined}
    >
      <div className="bg-cream/80 absolute top-4 right-4 z-10 rounded-lg px-2.5 py-1">
        <LanguageSwitcher />
      </div>

      {screenId ? (
        <ScreenshotScreen id={screenId} />
      ) : (
        <section className="flex min-h-full flex-col items-center justify-center gap-4 p-14 text-center">
          <h1 className="text-3xl font-bold">{t('flow.splash.title')}</h1>
          <p className="text-lg font-medium opacity-60">
            Unknown screenshot id. Use /screenshots/splash, /screenshots/lobby,
            etc.
          </p>
        </section>
      )}
    </div>
  )
}
