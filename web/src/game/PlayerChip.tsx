import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RosterPlayer } from './protocol'
import { useLobbySelectionContext } from './useLobbySelectionContext'
import { CloseIcon } from '../ui/primitives'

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
    renamePlayer,
    canKickPlayer,
    kickPlayer,
    beginDrag,
    endDrag,
  } = useLobbySelectionContext()

  const isYou = player.id === youId
  const isOnDevice = seatedIds.includes(player.id)
  const isPicked = isPlayerPicked(player.id)
  const isChip = variant === 'chip'

  // You may rename any seat on this device (your own name, or a co-seated guest —
  // ADR 0007). In the local game every Player is on-device, so all chips qualify.
  // Renaming is independent of team-picking, so it stays available even when the
  // chip is read-only (Free-for-all).
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(player.nickname)

  // While editing, freeze pick/drag so the two interactions can't fight.
  const canPick = !readOnly && !editing && canPickChip(player)
  const isMoving = isPicked && player.teamId !== ''

  function startRename() {
    setDraftName(player.nickname)
    setEditing(true)
  }

  function commitRename() {
    const trimmed = draftName.trim()
    if (trimmed && trimmed !== player.nickname) {
      renamePlayer(player.id, trimmed)
    }
    setEditing(false)
  }

  const container = `${
    isChip
      ? 'inline-flex items-center gap-1.5 rounded-[14px] px-3.5 py-2 text-base'
      : 'flex w-full items-center gap-2 rounded-[14px] px-3.5 py-2.5 text-lg'
  } ${isYou ? 'font-bold' : 'font-semibold'} ${
    isPicked
      ? 'border-[3px] border-[#3d8bff] bg-[#e8f2ff] shadow-[0_0_0_2px_rgba(61,139,255,0.25)]'
      : 'border-ink border-[3px] bg-white'
  } ${player.connected ? '' : 'opacity-45'}`

  if (editing) {
    return (
      <div
        className={`${
          isChip
            ? 'inline-flex items-center gap-1.5 rounded-[14px] px-2 py-1.5 text-base'
            : 'flex w-full items-center gap-2 rounded-[14px] px-2 py-1.5 text-lg'
        } border-[3px] border-[#3d8bff] bg-white`}
      >
        <input
          value={draftName}
          // Focus is user-initiated (they just tapped the ✎ on this chip), not an
          // on-load grab, so the a11y concern doesn't apply here.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          maxLength={24}
          onChange={(event) => {
            setDraftName(event.target.value)
          }}
          onBlur={commitRename}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              commitRename()
            } else if (event.key === 'Escape') {
              setEditing(false)
            }
          }}
          aria-label={t('flow.lobby.renameAria', { name: player.nickname })}
          className="border-ink text-ink min-w-0 flex-1 rounded-[10px] border-[3px] bg-white px-2.5 py-1 text-base font-semibold"
        />
      </div>
    )
  }

  return (
    <div className={container}>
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
        className={`min-w-0 bg-transparent text-left ${
          isChip ? '' : 'flex-1'
        } ${canPick ? 'cursor-grab' : 'cursor-default'}`}
      >
        {player.nickname}
        {!player.connected && (
          <span className="ml-2 text-xs font-semibold opacity-55">
            {t('flow.lobby.offline')}
          </span>
        )}
      </button>
      {isPicked && isMoving ? (
        <span className="border-ink text-ink rounded-lg border-2 bg-[#3d8bff] px-2 py-0.5 text-xs font-bold">
          {t('flow.lobby.moving')}
        </span>
      ) : isPicked ? (
        <span className="text-ink rounded-lg border-2 border-[#3d8bff] bg-white px-2 py-0.5 text-xs font-bold">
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
      {isOnDevice && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            startRename()
          }}
          aria-label={t('flow.lobby.renameAria', { name: player.nickname })}
          className="cursor-pointer text-sm opacity-55 hover:opacity-90"
        >
          ✎
        </button>
      )}
      {canKickPlayer(player) && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            kickPlayer(player.id)
          }}
          aria-label={t('flow.lobby.kickPlayerAria', { name: player.nickname })}
          className="border-ink flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-full border-2 bg-[#ffe8e8] text-lg font-bold text-[#c0392b]"
        >
          <CloseIcon />
        </button>
      )}
    </div>
  )
}
