import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { LanguageSlotProvider } from '../components/LanguageSlot'
import SystemScreen from '../components/SystemScreen'
import FinishedView from '../game/FinishedView'
import LobbyView from '../game/LobbyView'
import NicknameView from '../game/NicknameView'
import PlayView from '../game/PlayView'
import SplashView from '../game/SplashView'
import SubmissionView from '../game/SubmissionView'
import i18n from '../i18n'
import { ChunkyButton } from '../ui/primitives'
import { SCREENSHOTS_PATH } from '../devRoutes'
import {
  emptyCanvas,
  emptyStrokeTraffic,
  finishedView,
  intermissionView,
  isScreenshotId,
  joinCode,
  lobbyAloneView,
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
  submissionHandoffView,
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
        <SubmissionView
          view={submissionHandoffView}
          actions={noopActions}
          onLeave={noopCallback}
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
      // Describer play screen at lg+ viewport: inline sidebar shows settings, roster, and guessed list.
      return (
        <PlayView
          view={playDescriberView}
          actions={noopActions}
          canvas={emptyCanvas}
          strokeTraffic={emptyStrokeTraffic}
          onLeave={noopCallback}
        />
      )
    case 'finished':
      return (
        <FinishedView
          view={finishedView}
          onLeave={noopCallback}
          onRematch={noopCallback}
        />
      )
    case 'lobby-alone':
      return (
        <LobbyView
          joinCode={joinCode}
          link={shareLink}
          status={lobbyStatus}
          view={lobbyAloneView}
          actions={noopActions}
          onLeave={noopCallback}
        />
      )
    case 'system':
      // The system-screen shape (GameRouter's superseded state): one Sticker on the cream table.
      return (
        <SystemScreen
          alert
          title={i18n.t('flow.lobby.supersededTitle')}
          body={i18n.t('flow.lobby.supersededBody')}
        >
          <ChunkyButton variant="green" className="py-3">
            {i18n.t('flow.lobby.supersededAction')}
          </ChunkyButton>
          <ChunkyButton variant="white" className="py-3">
            {i18n.t('flow.lobby.leave')}
          </ChunkyButton>
        </SystemScreen>
      )
  }
}

export default function ScreenshotGallery() {
  const { t } = useTranslation()
  const screenId = screenIdFromPath(window.location.pathname)

  useEffect(() => {
    // `?lang=uk` renders a fixture in Ukrainian for the locale pass; the captured set stays English.
    const lang = new URLSearchParams(window.location.search).get('lang')
    void i18n.changeLanguage(lang === 'uk' ? 'uk' : 'en')
  }, [])

  return (
    <div
      className="bg-cream text-ink relative h-screen w-full overflow-auto"
      data-screenshot-ready={screenId ? '' : undefined}
    >
      <LanguageSlotProvider>
        {screenId ? (
          <ScreenshotScreen id={screenId} />
        ) : (
          <section className="flex min-h-full flex-col items-center justify-center gap-4 p-14 text-center">
            <h1 className="text-3xl font-bold">{t('flow.splash.title')}</h1>
            <p className="text-ink-muted text-lg font-medium">
              Unknown screenshot id. Use /screenshots/splash,
              /screenshots/lobby, etc.
            </p>
          </section>
        )}
      </LanguageSlotProvider>
    </div>
  )
}
