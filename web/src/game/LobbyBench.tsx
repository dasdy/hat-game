import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChunkyButton } from '../ui/primitives'
import DeviceSeatList from './DeviceSeatList'
import PlayerChip from './PlayerChip'
import type { RosterPlayer } from './protocol'

interface LobbyBenchProps {
  isFFA: boolean
  players: RosterPlayer[]
  seatedIds: string[]
  hostId: string
  deviceCount: number
  canAddGuest: boolean
  canManageSeats: boolean
  onAddPlayer: (name: string) => void
  onRemovePlayer: (playerId: string) => void
}

/**
 * The 🎒 Bench: players waiting for a team (or, in Free-for-all, the whole roster).
 * Chips drag onto a team or tap-to-pick. "+ guest" seats another Player on this
 * device; "manage" expands the on-device seat list (ADR 0007 shared device).
 */
export default function LobbyBench({
  isFFA,
  players,
  seatedIds,
  hostId,
  deviceCount,
  canAddGuest,
  canManageSeats,
  onAddPlayer,
  onRemovePlayer,
}: LobbyBenchProps) {
  const { t } = useTranslation()
  const [adding, setAdding] = useState(false)
  const [nickname, setNickname] = useState('')
  const [managing, setManaging] = useState(false)

  const benchPlayers = isFFA
    ? players
    : players.filter((player) => player.teamId === '')

  function submitGuest() {
    const name = nickname.trim()
    if (name) {
      onAddPlayer(name)
      setNickname('')
      setAdding(false)
    }
  }

  return (
    <div className="mb-5 rounded-[20px] border-4 border-dashed border-[#b9b09a] bg-white/45 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
        <p className="text-[15px] font-bold">
          {isFFA ? t('flow.lobby.benchFFA') : t('flow.lobby.bench')}
          {!isFFA && (
            <span className="ml-1 font-medium opacity-55">
              {t('flow.lobby.benchHint')}
            </span>
          )}
        </p>
        {canManageSeats && (
          <button
            type="button"
            onClick={() => {
              setManaging((open) => !open)
            }}
            aria-expanded={managing}
            className="text-[13px] font-semibold opacity-60"
          >
            {t('flow.lobby.onDeviceCount', { count: deviceCount })}
            <span className="underline"> {t('flow.lobby.manage')}</span>{' '}
            {managing ? '▴' : '▾'}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {benchPlayers.map((player) => (
          <PlayerChip
            key={player.id}
            player={player}
            teamId=""
            variant="chip"
            readOnly={isFFA}
          />
        ))}
        {!isFFA && benchPlayers.length === 0 && (
          <span className="text-[15px] font-semibold opacity-55">
            {t('flow.lobby.allSeated')}
          </span>
        )}

        {canAddGuest &&
          (adding ? (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                submitGuest()
              }}
            >
              <input
                value={nickname}
                // The Player just clicked "+ guest" to add a seat, so focusing the
                // freshly revealed field is the expected continuation, not a grab.
                // eslint-disable-next-line jsx-a11y/no-autofocus
                autoFocus
                onChange={(event) => {
                  setNickname(event.target.value)
                }}
                className="border-ink rounded-xl border-3 px-3 py-2 text-base font-semibold"
                placeholder={t('flow.nickname.placeholder')}
              />
              <ChunkyButton className="px-4 py-2 text-sm" type="submit">
                {t('flow.lobby.addPlayerConfirm')}
              </ChunkyButton>
              <button
                type="button"
                className="text-sm font-semibold underline opacity-60"
                onClick={() => {
                  setAdding(false)
                  setNickname('')
                }}
              >
                {t('flow.nickname.back')}
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAdding(true)
              }}
              className="text-ink rounded-[14px] border-3 border-dashed border-[#b9b09a] px-3.5 py-2 text-[15px] font-bold"
            >
              {t('flow.lobby.addGuest')}
            </button>
          ))}
      </div>

      {canManageSeats && managing && (
        <DeviceSeatList
          players={players}
          seatedIds={seatedIds}
          hostId={hostId}
          onRemovePlayer={onRemovePlayer}
        />
      )}
    </div>
  )
}
