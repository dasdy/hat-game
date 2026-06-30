import { useTranslation } from 'react-i18next'
import type { RosterPlayer } from './protocol'
import { useLobbySelectionContext } from './useLobbySelectionContext'

interface PlayerChipProps {
  player: RosterPlayer
  teamId: string
  readOnly?: boolean
  /** 'row' fills the team column; 'chip' is the compact pill used on the bench. */
  variant?: 'row' | 'chip'
}

export default function PlayerChip({
  player,
  teamId,
  readOnly = false,
  variant = 'row',
}: PlayerChipProps) {
  const { t } = useTranslation()
  const {
    youId,
    seatedIds,
    isPlayerPicked,
    canPickChip,
    pickPlayer,
    beginDrag,
    endDrag,
  } = useLobbySelectionContext()

  const isYou = player.id === youId
  const isOnDevice = seatedIds.includes(player.id)
  const isPicked = isPlayerPicked(player.id)
  const canPick = !readOnly && canPickChip(player)
  const isMoving = isPicked && player.teamId !== ''
  const isChip = variant === 'chip'

  const layout = isChip
    ? 'inline-flex items-center gap-1.5 rounded-[14px] px-3.5 py-2 text-base'
    : 'flex w-full items-center gap-2 rounded-[14px] px-3.5 py-2.5 text-lg'

  return (
    <button
      type="button"
      disabled={!canPick}
      draggable={canPick}
      onDragStart={
        canPick
          ? (event) => {
              // Some browsers won't start a drag without a payload; the drop
              // handler reads draggingId from context, not this value.
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', player.id)
              beginDrag(player.id)
            }
          : undefined
      }
      onDragEnd={canPick ? endDrag : undefined}
      onClick={
        canPick
          ? (event) => {
              event.stopPropagation()
              pickPlayer(teamId, player.id)
            }
          : undefined
      }
      className={`${layout} ${isYou ? 'font-bold' : 'font-semibold'} ${
        isPicked
          ? 'border-[3px] border-[#3d8bff] bg-[#e8f2ff] shadow-[0_0_0_2px_rgba(61,139,255,0.25)]'
          : 'border-ink border-[3px] bg-white'
      } ${canPick ? 'cursor-grab' : 'cursor-default'} ${player.connected ? '' : 'opacity-45'}`}
    >
      <span className={isChip ? 'text-left' : 'flex-1 text-left'}>
        {player.nickname}
        {!player.connected && (
          <span className="ml-2 text-xs font-semibold opacity-55">
            {t('flow.lobby.offline')}
          </span>
        )}
      </span>
      {isPicked && isMoving ? (
        <span className="rounded-lg bg-[#3d8bff] px-2 py-0.5 text-xs font-bold text-white">
          {t('flow.lobby.moving')}
        </span>
      ) : isPicked ? (
        <span className="rounded-lg border-2 border-[#3d8bff] bg-white px-2 py-0.5 text-xs font-bold text-[#3d8bff]">
          {t('flow.lobby.selected')}
        </span>
      ) : player.isHost ? (
        <span className="border-ink bg-toy-yellow rounded-lg border-2 px-2 py-px text-[13px] font-semibold">
          {t('flow.lobby.host')}
        </span>
      ) : isYou || isOnDevice ? (
        <span className="text-[13px] font-semibold opacity-55">
          {t('flow.lobby.you')}
        </span>
      ) : null}
    </button>
  )
}
