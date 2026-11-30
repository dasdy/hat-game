import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RosterPlayer } from './protocol'
import { useLobbySelectionContext } from './useLobbySelectionContext'
import InlineConfirm from '../ui/InlineConfirm'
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

  // Kick asks first, in place: the chip becomes the confirm, with Keep as the safe primary.
  const [confirmingKick, setConfirmingKick] = useState(false)
  const refocusKick = useRef(false)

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
      : 'flex w-full items-center gap-1.5 rounded-[14px] px-2.5 py-2 text-base lg:gap-2 lg:px-3.5 lg:py-2.5 lg:text-lg'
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

  if (confirmingKick && canKickPlayer(player)) {
    return (
      <InlineConfirm
        className={isChip ? 'inline-block max-w-72' : 'w-full'}
        message={t('flow.lobby.kickConfirm', { name: player.nickname })}
        confirmLabel={t('flow.lobby.kickConfirmYes')}
        cancelLabel={t('flow.lobby.kickConfirmNo')}
        onConfirm={() => {
          setConfirmingKick(false)
          kickPlayer(player.id)
        }}
        onCancel={() => {
          refocusKick.current = true
          setConfirmingKick(false)
        }}
      />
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
        className={`min-w-0 truncate bg-transparent text-left ${
          isChip ? '' : 'flex-1'
        } ${canPick ? 'cursor-grab' : 'cursor-default'}`}
      >
        {player.nickname}
        {!player.connected && (
          <span className="text-ink-muted ml-2 text-[13px] font-semibold">
            {t('flow.lobby.offline')}
          </span>
        )}
      </button>
      {isPicked && isMoving ? (
        <span className="border-ink text-ink shrink-0 rounded-lg border-2 bg-[#3d8bff] px-2 py-0.5 text-[13px] font-bold">
          {t('flow.lobby.moving')}
        </span>
      ) : isPicked ? (
        <span className="text-ink shrink-0 rounded-lg border-2 border-[#3d8bff] bg-white px-2 py-0.5 text-[13px] font-bold">
          {t('flow.lobby.selected')}
        </span>
      ) : player.isHost ? (
        // On a phone two Team cards share the width, so the badge shrinks to the crown alone and
        // the nickname keeps the room ("ОРГАНІЗАТОР" filled the whole row).
        <span
          title={t('flow.lobby.host')}
          className="border-ink bg-toy-yellow shrink-0 rounded-lg border-2 px-1.5 py-px text-[13px] font-semibold lg:px-2"
        >
          <span className="max-lg:sr-only">{t('flow.lobby.host')}</span>
          <span aria-hidden className="lg:hidden">
            👑
          </span>
        </span>
      ) : isYou || isOnDevice ? (
        <span className="text-ink-muted shrink-0 text-[13px] font-semibold">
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
          className="text-ink-muted hover:text-ink cursor-pointer text-sm"
        >
          ✎
        </button>
      )}
      {canKickPlayer(player) && (
        <button
          ref={(node) => {
            if (node && refocusKick.current) {
              refocusKick.current = false
              node.focus()
            }
          }}
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            setConfirmingKick(true)
          }}
          aria-label={t('flow.lobby.kickPlayerAria', { name: player.nickname })}
          // 32px (36px on lg) visual inside the chip's row; the ::before pad takes the tap area to 44px.
          className="border-toy-red text-danger-ink relative flex h-8 w-8 flex-none cursor-pointer items-center justify-center rounded-full border-[3px] bg-white text-lg font-bold before:absolute before:-inset-1.5 before:content-[''] lg:h-9 lg:w-9 lg:before:-inset-1"
        >
          <CloseIcon />
        </button>
      )}
    </div>
  )
}
