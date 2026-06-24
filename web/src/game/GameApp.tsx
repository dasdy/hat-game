import { useState } from 'react'
import { createGame, resolveCode } from '../api'
import LanguageSwitcher from '../components/LanguageSwitcher'
import { translateApiError } from '../i18n/translateApiError'
import { readNickname, writeNickname } from '../storage'
import LobbyView from './LobbyView'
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

// A shared link lands as /?code=HATX7; pull the code out so the splash can prefill it.
function codeFromUrl(): string {
  return (
    new URLSearchParams(window.location.search).get('code')?.toUpperCase() ?? ''
  )
}

/**
 * GameApp is the real, server-wired flow: Splash → Nickname → Lobby. It owns the pre-connection
 * steps (create / resolve a code) and hands a confirmed identity to the lobby, which opens the
 * WebSocket. The Toybox design showcase still lives in the tree for reference but is no longer
 * the landing screen.
 */
export default function GameApp() {
  const [phase, setPhase] = useState<Phase>({ name: 'splash' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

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
    setError(null)
    setPhase({ name: 'splash' })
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
          onCreate={() => void handleCreate()}
          onJoin={(code) => void handleJoin(code)}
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
        <LobbyView
          gameId={phase.gameId}
          joinCode={phase.joinCode}
          link={phase.link}
          nickname={phase.nickname}
          onLeave={backToSplash}
        />
      )}
    </div>
  )
}
