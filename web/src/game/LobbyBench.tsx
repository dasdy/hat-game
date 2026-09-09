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
  hostControls: boolean
  onAddPlayer: (name: string) => void
  onRemovePlayer: (playerId: string) => void
  onResetAssignments: () => void
  onShuffleAssignments: () => void
}

/**
 * The 🎒 Bench: players waiting for a team (or, in Free-for-all, the whole roster).
 * Chips drag onto a team or tap-to-pick. "+ guest" seats another Player on this
 * device; "manage" expands the on-device seat list (ADR 0007 shared device).
 *
 * The Host also gets the bulk roster controls here (issue 96): "Shuffle players"
 * deals everyone onto Teams, "Everyone to the Bench" clears the board. They are
 * Teams-only, and the Bench box always renders (falling back to allSeated), so
 * they stay reachable after a Shuffle empties it.
 */
export default function LobbyBench({
  isFFA,
  players,
  seatedIds,
  hostId,
  deviceCount,
  canAddGuest,
  canManageSeats,
  hostControls,
  onAddPlayer,
  onRemovePlayer,
  onResetAssignments,
  onShuffleAssignments,
}: LobbyBenchProps) {
  const { t } = useTranslation()
  const [adding, setAdding] = useState(false)
  const [nickname, setNickname] = useState('')
  const [managing, setManaging] = useState(false)
  const [confirmingReset, setConfirmingReset] = useState(false)

  const benchPlayers = isFFA
    ? players
    : players.filter((player) => player.teamId === '')
  const showRosterControls = !isFFA && hostControls
  // Nothing to clear while the whole roster is already on the Bench, so the reset button goes
  // dead rather than sending a command that would broadcast nothing.
  const canReset = players.some((player) => player.teamId !== '')
  // Drop a held confirm the moment there is nothing left to clear (another client may have reset
  // the roster meanwhile), so the prompt never outlives what it was asking about.
  const showResetConfirm = confirmingReset && canReset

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
        <div className="flex flex-wrap items-center gap-2.5">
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
          {showRosterControls &&
            (showResetConfirm ? (
              // Same inline confirm as the Free-for-all switch (PlayFormatControl): it replaces
              // the buttons in place, so the Bench does not jump while the Host decides. Only the
              // reset asks — a shuffle immediately replaces what it destroyed, while a reset
              // leaves a blank board.
              <div className="rounded-xl border-3 border-[#ff9f43] bg-[#fff8ef] p-3">
                <p className="mb-2 text-sm font-medium">
                  {t('flow.lobby.confirmResetAssignments')}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <ChunkyButton
                    className="px-3 py-1.5 text-sm"
                    onClick={() => {
                      setConfirmingReset(false)
                      onResetAssignments()
                    }}
                  >
                    {t('flow.lobby.confirmResetConfirm')}
                  </ChunkyButton>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmingReset(false)
                    }}
                    className="text-sm font-semibold underline opacity-60"
                  >
                    {t('flow.lobby.confirmResetCancel')}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!canReset}
                  onClick={() => {
                    setConfirmingReset(true)
                  }}
                  className="text-ink rounded-[14px] border-3 border-dashed border-[#b9b09a] bg-white/70 px-3 py-1.5 text-[13px] font-bold disabled:opacity-40"
                >
                  {t('flow.lobby.resetAssignments')}
                </button>
                <button
                  type="button"
                  onClick={onShuffleAssignments}
                  className="border-ink text-ink bg-toy-yellow rounded-[14px] border-3 px-3 py-1.5 text-[13px] font-bold"
                >
                  {t('flow.lobby.shuffleAssignments')}
                </button>
              </>
            ))}
        </div>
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
