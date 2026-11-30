import { useTranslation } from 'react-i18next'
import type { RosterPlayer } from './protocol'

interface LobbyInviteProps {
  isLocal: boolean
  joinCode: string
  copied: boolean
  players: RosterPlayer[]
  onCopyLink: () => void
}

/**
 * The invite block at the top of the lobby's host rail: the join code with Copy link beside it,
 * and who is in the lobby. A local Game has no code, so only the headcount shows.
 */
export default function LobbyInvite({
  isLocal,
  joinCode,
  copied,
  players,
  onCopyLink,
}: LobbyInviteProps) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-2">
      {!isLocal && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xl font-bold">
            {t('flow.lobby.code')}{' '}
            <span className="text-toy-red text-2xl tracking-wide">
              {joinCode}
            </span>
          </div>
          <button
            type="button"
            className="border-ink cursor-pointer rounded-full border-[3px] bg-white px-3.5 py-1.5 text-sm font-bold shadow-[3px_3px_0_#1a1a2e] active:translate-x-px active:translate-y-px active:shadow-[2px_2px_0_#1a1a2e]"
            onClick={onCopyLink}
          >
            {copied ? t('flow.lobby.linkCopied') : t('flow.lobby.copyLink')}
          </button>
        </div>
      )}
      <p className="line-clamp-2 text-sm font-semibold">
        <span className="opacity-70">
          {t('flow.lobby.players', { count: players.length })}
        </span>
        {players.length > 0 && (
          <span className="font-medium opacity-55">
            {' · '}
            {players.map((player) => player.nickname).join(', ')}
          </span>
        )}
      </p>
    </div>
  )
}
