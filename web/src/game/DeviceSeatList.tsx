import { useTranslation } from 'react-i18next'
import type { RosterPlayer } from './protocol'
import { CloseIcon } from '../ui/primitives'

interface DeviceSeatListProps {
  players: RosterPlayer[]
  seatedIds: string[]
  hostId: string
  onRemovePlayer: (playerId: string) => void
}

/**
 * The expandable "On this device" roster behind the bench's "manage" toggle:
 * every seat held on this client, with the Host badge and a remove control for
 * the others (you cannot evict the Host seat — ADR 0007 shared device).
 */
export default function DeviceSeatList({
  players,
  seatedIds,
  hostId,
  onRemovePlayer,
}: DeviceSeatListProps) {
  const { t } = useTranslation()
  const seatedPlayers = seatedIds
    .map((id) => players.find((player) => player.id === id))
    .filter((player): player is RosterPlayer => player !== undefined)

  if (seatedPlayers.length === 0) {
    return null
  }

  return (
    <ul className="mt-3 flex flex-col gap-2">
      {seatedPlayers.map((player) => (
        <li
          key={player.id}
          className="border-ink flex items-center gap-2 rounded-xl border-3 bg-white px-3.5 py-2.5"
        >
          <span className="flex-1 text-lg font-semibold">
            {player.nickname}
          </span>
          {player.id === hostId ? (
            <span className="border-ink bg-toy-yellow rounded-lg border-2 px-2 py-px text-[13px] font-semibold">
              {t('flow.lobby.host')}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => {
                onRemovePlayer(player.id)
              }}
              aria-label={t('flow.lobby.removePlayerAria', {
                name: player.nickname,
              })}
              className="border-ink flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-full border-2 bg-[#ffe8e8] text-lg font-bold text-[#c0392b]"
            >
              <CloseIcon />
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}
