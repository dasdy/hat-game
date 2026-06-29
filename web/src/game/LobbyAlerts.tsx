import { useTranslation } from 'react-i18next'
import { ChunkyButton, Sticker } from '../ui/primitives'
import type { GameView } from './connection'
import DeviceSeatsPanel from './DeviceSeatsPanel'
import PlayerChip from './PlayerChip'
import type { RosterPlayer } from './protocol'
import type { GameStatus } from './useGame'

interface LobbyAlertsProps {
  isLocal: boolean
  isFFA: boolean
  status: GameStatus
  view: GameView
  hostControls: boolean
  unassigned: RosterPlayer[]
  addingPlayer: boolean
  extraNickname: string
  onExtraNicknameChange: (value: string) => void
  onStartAdding: () => void
  onCancelAdding: () => void
  onAddPlayer: (name: string) => void
  onRemovePlayer: (playerId: string) => void
}

export default function LobbyAlerts({
  isLocal,
  isFFA,
  status,
  view,
  hostControls,
  unassigned,
  addingPlayer,
  extraNickname,
  onExtraNicknameChange,
  onStartAdding,
  onCancelAdding,
  onAddPlayer,
  onRemovePlayer,
}: LobbyAlertsProps) {
  const { t } = useTranslation()
  const players = view.players

  return (
    <>
      {!isFFA && unassigned.length > 0 && (
        <Sticker className="mb-5 p-4">
          <p className="mb-2 text-sm font-semibold opacity-60">
            {t('flow.lobby.unassignedHint', {
              names: unassigned.map((player) => player.nickname).join(', '),
            })}
          </p>
          <div className="flex flex-wrap gap-2">
            {unassigned.map((player) => (
              <PlayerChip key={player.id} player={player} teamId="" />
            ))}
          </div>
        </Sticker>
      )}

      {status === 'joined' && !isLocal && (
        <DeviceSeatsPanel
          players={players}
          seatedIds={view.seatedPlayerIds}
          hostId={view.hostId}
          addingPlayer={addingPlayer}
          extraNickname={extraNickname}
          onExtraNicknameChange={onExtraNicknameChange}
          onStartAdding={onStartAdding}
          onCancelAdding={onCancelAdding}
          onAddPlayer={onAddPlayer}
          onRemovePlayer={onRemovePlayer}
        />
      )}

      {isLocal && hostControls && view.stage === 'configuration' && (
        <Sticker className="mb-5 p-4">
          <p className="mb-2 text-sm font-semibold opacity-60">
            {t('flow.local.addPlayer')}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {addingPlayer ? (
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  const name = extraNickname.trim()
                  if (name) {
                    onAddPlayer(name)
                  }
                }}
              >
                <input
                  type="text"
                  value={extraNickname}
                  onChange={(event) => {
                    onExtraNicknameChange(event.target.value)
                  }}
                  className="border-ink rounded-xl border-3 px-3 py-2 text-base font-medium"
                  placeholder={t('flow.local.playerNickname')}
                />
                <ChunkyButton
                  variant="green"
                  className="px-4 py-2 text-sm"
                  type="submit"
                >
                  {t('flow.local.addPlayerConfirm')}
                </ChunkyButton>
                <ChunkyButton
                  variant="white"
                  className="px-4 py-2 text-sm"
                  type="button"
                  onClick={() => {
                    onCancelAdding()
                    onExtraNicknameChange('')
                  }}
                >
                  {t('flow.local.cancel')}
                </ChunkyButton>
              </form>
            ) : (
              <ChunkyButton
                variant="green"
                className="px-4 py-2 text-sm"
                onClick={onStartAdding}
              >
                {t('flow.local.addPlayer')}
              </ChunkyButton>
            )}
          </div>
        </Sticker>
      )}
    </>
  )
}
