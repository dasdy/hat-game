import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RosterPlayer, TeamWire } from './protocol'
import { useLobbySelectionContext } from './useLobbySelectionContext'
import PlayerChip from './PlayerChip'
import { CloseIcon } from '../ui/primitives'

interface TeamColumnProps {
  team: TeamWire
  color: string
  players: RosterPlayer[]
  hostControls: boolean
  editing: string | null
  canRemove: boolean
  onStartRename: () => void
  onRename: (name: string) => void
  onEndRename: () => void
  onRemove: () => void
}

export default function TeamColumn({
  team,
  color,
  players,
  hostControls,
  editing,
  canRemove,
  onStartRename,
  onRename,
  onEndRename,
  onRemove,
}: TeamColumnProps) {
  const { t } = useTranslation()
  const {
    assignToTeam,
    pickedPlayerName,
    showDropTarget,
    moveToTeam,
    draggingId,
    endDrag,
  } = useLobbySelectionContext()
  const [draftName, setDraftName] = useState(team.name)
  const [isDragOver, setIsDragOver] = useState(false)

  function startRename() {
    setDraftName(team.name)
    onStartRename()
  }

  function commitRename() {
    const trimmed = draftName.trim()
    if (trimmed && trimmed !== team.name) {
      onRename(trimmed)
    } else {
      setDraftName(team.name)
    }
    onEndRename()
  }

  return (
    <div
      onDragOver={(event) => {
        // Calling preventDefault is what marks this element as a valid drop zone.
        if (draggingId) {
          event.preventDefault()
          setIsDragOver(true)
        }
      }}
      onDragLeave={() => {
        setIsDragOver(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        if (draggingId) {
          moveToTeam(draggingId, team.id)
        }
        endDrag()
        setIsDragOver(false)
      }}
      data-team-column={team.id}
      className={`min-w-[150px] flex-[1_1_150px] rounded-[22px] border-[5px] p-3 shadow-[6px_6px_0_#1a1a2e] transition-shadow lg:min-h-[232px] lg:min-w-[200px] lg:flex-[1_1_220px] lg:p-4 ${
        isDragOver
          ? 'outline-ink border-white outline-4 outline-offset-2 outline-dashed'
          : 'border-ink'
      }`}
      style={{ background: color, maxWidth: 360 }}
    >
      <div className="text-ink mb-2.5 flex items-center justify-between gap-2 lg:mb-3.5">
        {editing === team.id ? (
          <input
            value={draftName}
            // Focus is user-initiated (they just clicked to rename this team),
            // not an on-load focus grab, so the a11y concern doesn't apply here.
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            onChange={(e) => {
              setDraftName(e.target.value)
            }}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitRename()
              }
            }}
            className="border-ink text-ink min-w-0 flex-1 rounded-[10px] border-[3px] bg-white px-2.5 py-1 text-xl font-bold"
          />
        ) : hostControls ? (
          <button
            type="button"
            onClick={startRename}
            className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg text-xl font-bold [overflow-wrap:anywhere] lg:text-[22px]"
          >
            {team.name} <span className="text-sm">✎</span>
          </button>
        ) : (
          <span className="min-w-0 text-xl font-bold [overflow-wrap:anywhere] lg:text-[22px]">
            {team.name}
          </span>
        )}
        <div className="flex items-center gap-1.5">
          {canRemove && (
            <button
              type="button"
              onClick={onRemove}
              aria-label={t('flow.lobby.removeTeam')}
              className="border-ink flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-full border-2 bg-white/40 text-lg font-bold"
            >
              <CloseIcon />
            </button>
          )}
          <span className="shrink-0 rounded-full bg-white/40 px-2.5 py-px text-lg font-bold">
            {players.length}
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-2 lg:gap-2.5">
        {players.map((player) => (
          <PlayerChip key={player.id} player={player} teamId={team.id} />
        ))}
        {showDropTarget(team.id) && (
          <button
            type="button"
            onClick={() => {
              assignToTeam(team.id)
            }}
            className="border-ink cursor-pointer rounded-[14px] border-[3px] border-dashed bg-white/40 px-3.5 py-2.5 text-left text-base font-bold transition-colors hover:bg-white/60"
          >
            {t('flow.lobby.moveHere', { name: pickedPlayerName || 'player' })}
          </button>
        )}
        {players.length === 0 && !showDropTarget(team.id) && (
          <div className="border-ink/50 rounded-[13px] border-[3px] border-dashed px-3.5 py-4 text-center text-sm font-bold">
            {t('flow.lobby.dropHere')}
          </div>
        )}
      </div>
    </div>
  )
}
