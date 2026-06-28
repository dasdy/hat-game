import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createGame, resolveCode } from '../api'
import LanguageSwitcher from '../components/LanguageSwitcher'
import { translateApiError } from '../i18n/translateApiError'
import { clearLocalGame } from '../local/localGameStorage'
import LocalGameShell from '../local/LocalGameShell'
import { readResumableLocalGame } from '../local/readResumableLocalGame'
import {
  createLocalGame,
  persistState,
  type StubEngineState,
} from '../local/stubEngine'
import { readNickname, writeNickname } from '../storage'
import GameRouter from './GameRouter'
import NicknameView from './NicknameView'
import SplashView from './SplashView'

type Phase =
  | { name: 'splash' }
  | { name: 'nickname'; gameId: string; joinCode: string; link: string }
  | {
      name: 'lobby'
      gameId: string
      joinCode: string
      link: string
      nickname: string
    }
  | { name: 'local'; initialState?: StubEngineState }

function codeFromUrl(): string {
  return (
    new URLSearchParams(window.location.search).get('code')?.toUpperCase() ?? ''
  )
}

function defaultHostNickname(): string {
  const saved = readNickname().trim()
  return saved || 'Host'
}

export default function GameApp() {
  const { t } = useTranslation()
  const [phase, setPhase] = useState<Phase>({ name: 'splash' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hasResumableGame, setHasResumableGame] = useState(
    () => readResumableLocalGame() !== null,
  )

  const refreshSplash = useCallback(
    (idleEnded = false) => {
      setHasResumableGame(readResumableLocalGame() !== null)
      setError(idleEnded ? t('flow.local.idleEnded') : null)
      setPhase({ name: 'splash' })
    },
    [t],
  )

  function beginLocalGame(state: StubEngineState) {
    persistState(state)
    writeNickname(state.players.find((p) => p.isHost)?.nickname ?? 'Host')
    setError(null)
    setPhase({ name: 'local', initialState: state })
  }

  function handlePlayLocal() {
    beginLocalGame(createLocalGame(defaultHostNickname()))
  }

  function handleResumeLocal() {
    setError(null)
    setPhase({ name: 'local' })
  }

  function handleStartNewLocal() {
    clearLocalGame()
    setHasResumableGame(false)
    beginLocalGame(createLocalGame(defaultHostNickname()))
  }

  const handleLocalDiscarded = useCallback(() => {
    refreshSplash(true)
  }, [refreshSplash])

  async function handleCreate() {
    setBusy(true)
    setError(null)
    try {
      const game = await createGame()
      setPhase({
        name: 'nickname',
        gameId: game.id,
        joinCode: game.joinCode,
        link: game.link,
      })
    } catch (err) {
      setError(translateApiError(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleJoin(code: string) {
    setBusy(true)
    setError(null)
    try {
      const joinCode = code.toUpperCase()
      const resolved = await resolveCode(joinCode)
      setPhase({
        name: 'nickname',
        gameId: resolved.id,
        joinCode,
        link: resolved.link,
      })
    } catch (err) {
      setError(translateApiError(err))
    } finally {
      setBusy(false)
    }
  }

  function handleConfirm(nickname: string) {
    if (phase.name !== 'nickname') {
      return
    }
    writeNickname(nickname)
    setPhase({
      name: 'lobby',
      gameId: phase.gameId,
      joinCode: phase.joinCode,
      link: phase.link,
      nickname,
    })
  }

  function backToSplash() {
    refreshSplash()
  }

  return (
    <div className="bg-cream text-ink relative h-screen w-full overflow-auto">
      <div className="bg-cream/80 absolute top-4 right-4 z-10 rounded-lg px-2.5 py-1">
        <LanguageSwitcher />
      </div>

      {phase.name === 'splash' && (
        <SplashView
          initialCode={codeFromUrl()}
          busy={busy}
          error={error}
          hasResumableGame={hasResumableGame}
          onCreate={() => void handleCreate()}
          onJoin={(code) => void handleJoin(code)}
          onPlayLocal={handlePlayLocal}
          onResumeLocal={handleResumeLocal}
          onStartNewLocal={handleStartNewLocal}
        />
      )}

      {phase.name === 'nickname' && (
        <NicknameView
          joinCode={phase.joinCode}
          initialNickname={readNickname()}
          onConfirm={handleConfirm}
          onBack={backToSplash}
        />
      )}

      {phase.name === 'lobby' && (
        <GameRouter
          gameId={phase.gameId}
          joinCode={phase.joinCode}
          link={phase.link}
          nickname={phase.nickname}
          onLeave={backToSplash}
        />
      )}

      {phase.name === 'local' && (
        <LocalGameShell
          initialState={phase.initialState}
          onLeave={backToSplash}
          onDiscarded={handleLocalDiscarded}
        />
      )}
    </div>
  )
}
