import { useTranslation } from 'react-i18next'
import { ChunkyButton, Sticker } from '../ui/primitives'
import type { RosterPlayer } from './protocol'

interface DeviceSeatsPanelProps {
  players: RosterPlayer[]
  seatedIds: string[]
  hostId: string
  addingPlayer: boolean
  extraNickname: string
  onExtraNicknameChange: (value: string) => void
  onStartAdding: () => void
  onCancelAdding: () => void
  onAddPlayer: (name: string) => void
  onRemovePlayer: (playerId: string) => void
}

export default function DeviceSeatsPanel({
  players,
  seatedIds,
  hostId,
  addingPlayer,
  extraNickname,
  onExtraNicknameChange,
  onStartAdding,
  onCancelAdding,
  onAddPlayer,
  onRemovePlayer,
}: DeviceSeatsPanelProps) {
  const { t } = useTranslation()
  const multiSeat = seatedIds.length > 1
  const seatedPlayers = seatedIds
    .map((id) => players.find((player) => player.id === id))
    .filter((player): player is RosterPlayer => player !== undefined)

  return (
    <Sticker className="mb-5 p-4">
      {multiSeat && (
        <>
          <p className="mb-3 text-sm font-semibold opacity-60">
            {t('flow.lobby.onThisDevice')}
          </p>
          <ul className="mb-4 flex flex-col gap-2">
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
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {addingPlayer ? (
        <form
          className="flex flex-wrap items-center gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            const name = extraNickname.trim()
            if (name) {
              onAddPlayer(name)
            }
          }}
        >
          <label className="text-sm font-semibold opacity-60">
            {t('flow.lobby.addPlayerPrompt')}
          </label>
          <input
            value={extraNickname}
            onChange={(e) => {
              onExtraNicknameChange(e.target.value)
            }}
            className="border-ink rounded-xl border-3 px-3 py-2 text-lg font-semibold"
            placeholder={t('flow.nickname.placeholder')}
          />
          <ChunkyButton className="px-4 py-2" type="submit">
            {t('flow.lobby.addPlayerConfirm')}
          </ChunkyButton>
          <button
            type="button"
            className="text-sm font-semibold underline opacity-60"
            onClick={onCancelAdding}
          >
            {t('flow.nickname.back')}
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={onStartAdding}
          className="text-ink text-lg font-bold underline"
        >
          {t('flow.lobby.addPlayerOnDevice')}
        </button>
      )}
    </Sticker>
  )
}
