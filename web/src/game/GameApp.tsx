import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createGame, resolveCode } from '../api'
import { LanguageSlotProvider } from '../components/LanguageSlot'
import { translateApiError } from '../i18n/translateApiError'
import { DEV_INDEX_PATH } from '../devRoutes'
import { clearLocalGame } from '../local/localGameStorage'
import LocalGameRouter from '../local/LocalGameRouter'
import { readResumableLocalGame } from '../local/readResumableLocalGame'
import { readNickname, writeNickname } from '../storage'
import { clearGameCredentials } from './gamePersistence'
import GameRouter from './GameRouter'
import { codeFromUrl, stripCodeFromUrl, writeCodeToUrl } from './joinCodeUrl'
import NicknameView from './NicknameView'
import SplashView from './SplashView'

type Phase =
  | { name: 'splash' }
  | {
      name: 'nickname'
      gameId: string
      joinCode: string
      link: string
      createdByYou?: boolean
    }
  | {
      name: 'lobby'
      gameId: string
      joinCode: string
      link: string
      nickname: string
    }
  | { name: 'local'; resume: boolean }

/**
 * What went wrong, not its text: translating at render keeps the message in the
 * current language after a language switch.
 */
type SplashError = { kind: 'api'; cause: unknown } | { kind: 'idleEnded' }

function defaultHostNickname(): string {
  const saved = readNickname().trim()
  return saved || 'Host'
}

export default function GameApp() {
  const { t } = useTranslation()
  const [phase, setPhase] = useState<Phase>({ name: 'splash' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<SplashError | null>(null)
  const [hasResumableGame, setHasResumableGame] = useState(
    () => readResumableLocalGame() !== null,
  )

  // Opening a shared link (?code=…) resolves the join code on load instead of waiting for the
  // splash "Join game" tap. With a saved nickname we go straight to the lobby (the socket
  // auto-sends the join on open); otherwise we land on the prefilled nickname screen. Runs once on
  // mount, so returning to the splash later never re-triggers it. Resolve failure falls back to the
  // splash with the code prefilled.
  useEffect(() => {
    const code = codeFromUrl()
    if (!code) {
      return
    }
    void (async () => {
      try {
        const resolved = await resolveCode(code)
        const saved = readNickname().trim()
        if (saved) {
          setPhase({
            name: 'lobby',
            gameId: resolved.id,
            joinCode: code,
            link: resolved.link,
            nickname: saved,
          })
        } else {
          setPhase({
            name: 'nickname',
            gameId: resolved.id,
            joinCode: code,
            link: resolved.link,
          })
        }
      } catch (err) {
        setError({ kind: 'api', cause: err })
      }
    })()
  }, [])

  const refreshSplash = useCallback((idleEnded = false) => {
    setHasResumableGame(readResumableLocalGame() !== null)
    setError(idleEnded ? { kind: 'idleEnded' } : null)
    setPhase({ name: 'splash' })
  }, [])

  function leaveOnlineGame(gameId: string) {
    clearGameCredentials(gameId)
    stripCodeFromUrl()
    refreshSplash()
  }

  function handlePlayLocal() {
    clearLocalGame()
    writeNickname(defaultHostNickname())
    setError(null)
    setPhase({ name: 'local', resume: false })
  }

  function handleResumeLocal() {
    setError(null)
    setPhase({ name: 'local', resume: true })
  }

  function handleAbandonResumableGame() {
    clearLocalGame()
    setHasResumableGame(false)
    setError(null)
  }

  const handleLocalDiscarded = useCallback(() => {
    refreshSplash(true)
  }, [refreshSplash])

  async function handleCreate() {
    setBusy(true)
    setError(null)
    try {
      const game = await createGame()
      writeCodeToUrl(game.joinCode)
      setPhase({
        name: 'nickname',
        gameId: game.id,
        joinCode: game.joinCode,
        link: game.link,
        createdByYou: true,
      })
    } catch (err) {
      setError({ kind: 'api', cause: err })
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
      writeCodeToUrl(joinCode)
      setPhase({
        name: 'nickname',
        gameId: resolved.id,
        joinCode,
        link: resolved.link,
      })
    } catch (err) {
      setError({ kind: 'api', cause: err })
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

  function backToSplashFromNickname() {
    if (phase.name === 'nickname') {
      clearGameCredentials(phase.gameId)
    }
    stripCodeFromUrl()
    refreshSplash()
  }

  return (
    <div className="bg-cream text-ink relative h-screen w-full overflow-auto">
      {import.meta.env.DEV && (
        <a
          href={DEV_INDEX_PATH}
          className="bg-cream/80 text-ink-muted hover:text-ink absolute top-4 left-4 z-10 rounded-lg px-2.5 py-1 text-[13px] font-bold underline"
        >
          dev
        </a>
      )}

      <LanguageSlotProvider>
        {phase.name === 'splash' && (
          <SplashView
            initialCode={codeFromUrl()}
            busy={busy}
            error={
              error === null
                ? null
                : error.kind === 'idleEnded'
                  ? t('flow.local.idleEnded')
                  : translateApiError(error.cause)
            }
            hasResumableGame={hasResumableGame}
            onCreate={() => void handleCreate()}
            onJoin={(code) => void handleJoin(code)}
            onPlayLocal={handlePlayLocal}
            onResumeLocal={handleResumeLocal}
            onAbandonResumableGame={handleAbandonResumableGame}
          />
        )}

        {phase.name === 'nickname' && (
          <NicknameView
            joinCode={phase.joinCode}
            createdByYou={phase.createdByYou}
            initialNickname={readNickname()}
            onConfirm={handleConfirm}
            onBack={backToSplashFromNickname}
          />
        )}

        {phase.name === 'lobby' && (
          <GameRouter
            gameId={phase.gameId}
            joinCode={phase.joinCode}
            link={phase.link}
            nickname={phase.nickname}
            onLeave={() => {
              leaveOnlineGame(phase.gameId)
            }}
          />
        )}

        {phase.name === 'local' && (
          <LocalGameRouter
            hostNickname={defaultHostNickname()}
            resume={phase.resume}
            onLeave={() => {
              refreshSplash()
            }}
            onDiscarded={handleLocalDiscarded}
          />
        )}
      </LanguageSlotProvider>
    </div>
  )
}
