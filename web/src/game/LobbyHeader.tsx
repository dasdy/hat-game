import { useTranslation } from 'react-i18next'
import { ChunkyButton } from '../ui/primitives'
import type { GameStatus } from './useGame'

interface LobbyHeaderProps {
  isLocal: boolean
  status: GameStatus
  isFFA: boolean
  joinCode: string
  copied: boolean
  playerCount: number
  hintMovingName?: string
  autoSelectPlayer: boolean
  onCopyLink: () => void
}

export default function LobbyHeader({
  isLocal,
  status,
  isFFA,
  joinCode,
  copied,
  playerCount,
  hintMovingName,
  autoSelectPlayer,
  onCopyLink,
}: LobbyHeaderProps) {
  const { t } = useTranslation()

  let hint: string
  if (status === 'closed') {
    hint = t('flow.lobby.disconnected')
  } else if (isFFA) {
    hint = t('flow.lobby.hintFFA')
  } else if (hintMovingName && !autoSelectPlayer) {
    hint = t('flow.lobby.hintMoving', { name: hintMovingName })
  } else if (autoSelectPlayer) {
    hint = t('flow.lobby.hintPickTeam')
  } else {
    hint = t('flow.lobby.hintIdle')
  }

  return (
    <div className="mb-5 flex items-start justify-between gap-4">
      <div>
        <h1 className="text-4xl font-bold">{t('flow.lobby.title')}</h1>
        <p className="mt-1 text-base font-medium opacity-60">{hint}</p>
      </div>
      <div className="flex flex-col items-end gap-2">
        {!isLocal && (
          <>
            <div className="border-ink flex items-center gap-2.5 rounded-2xl border-4 bg-white px-4 py-2 text-xl font-bold">
              {t('flow.lobby.code')}{' '}
              <span className="text-toy-red tracking-wide">{joinCode}</span>
            </div>
            <ChunkyButton
              variant="white"
              className="px-4 py-2 text-sm"
              onClick={() => {
                onCopyLink()
              }}
            >
              {copied ? t('flow.lobby.linkCopied') : t('flow.lobby.copyLink')}
            </ChunkyButton>
          </>
        )}
        <div className="text-sm font-semibold opacity-55">
          {t('flow.lobby.players', { count: playerCount })}
        </div>
      </div>
    </div>
  )
}
