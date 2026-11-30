import { useTranslation } from 'react-i18next'
import { ChunkyButton } from '../ui/primitives'
import type { RosterPlayer } from './protocol'

interface LobbyInviteProps {
  isLocal: boolean
  joinCode: string
  copied: boolean
  players: RosterPlayer[]
  /** An online lobby with nobody but the Host: the block becomes the share-the-code empty state. */
  alone?: boolean
  onCopyLink: () => void
}

/**
 * The invite block at the top of the lobby's host rail: the join code with Copy link beside it,
 * and who is in the lobby. A local Game has no code, so only the headcount shows.
 *
 * While the Host is alone online, inviting is the only useful thing to do, so the block says so:
 * a headline telling them where the code goes (the call chat, PRODUCT.md's primary scene), the
 * code at display size, and Copy invite link as the one green action on the screen.
 */
export default function LobbyInvite({
  isLocal,
  joinCode,
  copied,
  players,
  alone = false,
  onCopyLink,
}: LobbyInviteProps) {
  const { t } = useTranslation()
  const headcount = (
    <p className="line-clamp-2 text-sm font-semibold">
      <span className="text-ink-muted">
        {t('flow.lobby.players', { count: players.length })}
      </span>
      {players.length > 0 && (
        <span className="text-ink-muted font-medium">
          {' · '}
          {players.map((player) => player.nickname).join(', ')}
        </span>
      )}
    </p>
  )

  if (!isLocal && alone) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl leading-tight font-bold text-balance">
            {t('flow.lobby.aloneTitle')}
          </h2>
          <p className="text-ink-muted text-sm font-medium text-pretty">
            {t('flow.lobby.aloneBody')}
          </p>
        </div>
        <p className="flex items-baseline gap-3">
          <span className="text-ink-muted text-base font-bold">
            {t('flow.lobby.code')}
          </span>
          <span className="text-danger-ink text-5xl leading-none font-bold tracking-[0.06em]">
            {joinCode}
          </span>
        </p>
        <ChunkyButton size="sm" className="w-full py-2.5" onClick={onCopyLink}>
          {copied ? t('flow.lobby.linkCopied') : t('flow.lobby.copyLink')}
        </ChunkyButton>
        {headcount}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {!isLocal && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xl font-bold">
            {t('flow.lobby.code')}{' '}
            <span className="text-danger-ink text-2xl tracking-wide">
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
      {headcount}
    </div>
  )
}
