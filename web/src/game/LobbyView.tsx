import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { translateErrorCode } from '../i18n/translateApiError'
import { ChunkyButton, Pill, Sticker } from '../toybox/ui'
import { useGame } from './useGame'

interface LobbyViewProps {
  gameId: string
  joinCode: string
  link: string
  nickname: string
  onLeave: () => void
}

/**
 * The live lobby: a flat roster that updates as Players come and go (teams arrive in issue 03).
 * The connection is owned by this view via useGame, so leaving the lobby tears it down.
 */
export default function LobbyView({
  gameId,
  joinCode,
  link,
  nickname,
  onLeave,
}: LobbyViewProps) {
  const { t } = useTranslation()
  const { status, view, errorCode } = useGame(gameId, nickname)
  const [copied, setCopied] = useState(false)

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      window.setTimeout(() => {
        setCopied(false)
      }, 1500)
    } catch {
      // Clipboard access can be denied; the link stays visible for manual copying.
    }
  }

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

  const players = view?.players ?? []

  return (
    <section className="min-h-full px-11 py-9">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-4xl font-bold">{t('flow.lobby.title')}</h1>
          <p className="mt-1 text-base font-medium opacity-60">
            {status === 'closed'
              ? t('flow.lobby.disconnected')
              : t('flow.lobby.players', { count: players.length })}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="border-ink flex items-center gap-2.5 rounded-2xl border-4 bg-white px-4 py-2 text-xl font-bold">
            {t('flow.lobby.code')}{' '}
            <span className="text-toy-red tracking-wide">{joinCode}</span>
          </div>
          <ChunkyButton
            variant="white"
            className="px-4 py-2 text-sm"
            onClick={() => void copyLink()}
          >
            {copied ? t('flow.lobby.linkCopied') : t('flow.lobby.copyLink')}
          </ChunkyButton>
        </div>
      </div>

      <Sticker className="p-5">
        {players.length === 0 ? (
          <p className="py-6 text-center text-lg font-medium opacity-50">
            {t('flow.lobby.empty')}
          </p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {players.map((player) => (
              <li
                key={player.id}
                className={`border-ink bg-cream flex items-center justify-between rounded-xl border-[3px] px-4 py-3 ${
                  player.connected ? '' : 'opacity-45'
                }`}
              >
                <span className="text-lg font-bold">
                  {player.nickname}
                  {player.id === view?.youId && (
                    <span className="ml-2 text-sm font-semibold opacity-55">
                      {t('flow.lobby.you')}
                    </span>
                  )}
                  {!player.connected && (
                    <span className="ml-2 text-sm font-semibold opacity-55">
                      {t('flow.lobby.offline')}
                    </span>
                  )}
                </span>
                {player.isHost && (
                  <Pill className="border-ink bg-toy-yellow text-ink px-3 py-1 text-xs">
                    {t('flow.lobby.host')}
                  </Pill>
                )}
              </li>
            ))}
          </ul>
        )}
      </Sticker>

      <div className="mt-6 flex items-center justify-between">
        <p className="text-base font-medium opacity-55">
          {t('flow.lobby.waiting')}
        </p>
        <button
          type="button"
          onClick={onLeave}
          className="text-base font-semibold underline opacity-60"
        >
          {t('flow.lobby.leave')}
        </button>
      </div>
    </section>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-5 p-14 text-center">
      {children}
    </section>
  )
}
