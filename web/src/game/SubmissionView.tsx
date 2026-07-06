import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChunkyButton, Sticker } from '../ui/primitives'
import {
  allPlayersSubmitted,
  canHostCommands,
  rosterSubmissionProgress,
} from './connection'
import type { GameView } from './gameView'
import HandoffSplash from './HandoffSplash'
import { MAX_ENTRY_LEN } from './lobbyBounds'
import type { GameActions } from './useGame'

interface SubmissionViewProps {
  view: GameView
  actions: GameActions
  connectionOffline?: boolean
  onLeave: () => void
}

export default function SubmissionView({
  view,
  actions,
  connectionOffline = false,
  onLeave,
}: SubmissionViewProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const hostControls = canHostCommands(view)
  const rosterReady = allPlayersSubmitted(view)
  const limit = view.entriesPerPlayer
  const myCount = view.myEntries.length
  const canAddMore = myCount < limit
  const youName = view.players.find(
    (player) => player.id === view.youId,
  )?.nickname
  const progress =
    view.stage === 'submission'
      ? rosterSubmissionProgress(view.players, view.submissionProgress)
      : view.submissionProgress
  const progressPct =
    progress && progress.totalPlayers > 0
      ? Math.round((progress.doneCount / progress.totalPlayers) * 100)
      : 0

  // Everyone still owing Entries, in roster order (progress.players follows the
  // roster), so the prompt lists all pending Players and doesn't jump on re-render.
  const waiting = (progress?.players ?? [])
    .filter((player) => !player.done && player.playerId !== view.youId)
    .map((player) => ({
      id: player.playerId,
      name: view.players.find(
        (rosterPlayer) => rosterPlayer.id === player.playerId,
      )?.nickname,
    }))
    .filter((player): player is { id: string; name: string } =>
      Boolean(player.name),
    )

  const submissionHandoffId = submissionHandoffTarget(view)
  if (submissionHandoffId) {
    const name =
      view.players.find((player) => player.id === submissionHandoffId)
        ?.nickname ?? ''
    return (
      <HandoffSplash
        playerName={name}
        context={t('flow.submission.title', { count: limit })}
        onConfirm={() => {
          actions.activatePlayer(submissionHandoffId)
        }}
      />
    )
  }

  function submitDraft() {
    const text = draft.trim()
    if (!text || !canAddMore) {
      return
    }
    actions.submitEntry(text)
    setDraft('')
  }

  function startEdit(id: string, text: string) {
    setEditingId(id)
    setEditDraft(text)
  }

  function cancelEdit() {
    setEditingId(null)
    setEditDraft('')
  }

  function commitEdit(id: string, original: string) {
    const text = editDraft.trim()
    // Empty commits are treated as a cancel, not a delete (deletion has its own × control).
    if (text && text !== original) {
      actions.editEntry(id, text)
    }
    cancelEdit()
  }

  function removeEntry(id: string) {
    if (editingId === id) {
      cancelEdit()
    }
    actions.removeEntry(id)
  }

  return (
    <section className="min-h-full px-11 py-9">
      <div className="mb-5 text-center">
        <h1 className="text-4xl font-bold">
          {youName
            ? t('flow.submission.titleNamed', { name: youName, count: limit })
            : t('flow.submission.title', { count: limit })}
        </h1>
        <p className="mt-1 text-base font-medium opacity-60">
          {t('flow.submission.subtitle')}
        </p>
      </div>

      <div className="mx-auto flex w-full max-w-[900px] items-start gap-9">
        <div className="flex flex-1 flex-col gap-3">
          {view.myEntries.map((entry, index) => (
            <div
              key={entry.id}
              className={`border-ink flex items-center gap-3 rounded-2xl border-4 bg-white px-4 py-3 shadow-[4px_4px_0_#2ec27e] ${
                // A not-yet-confirmed optimistic Entry (issue 81) reads as in-flight and can't be
                // edited/removed until its server echo lands.
                entry.pending ? 'opacity-50' : ''
              }`}
            >
              <span className="border-ink bg-toy-green flex h-6 w-6 items-center justify-center rounded-full border-2 text-sm text-white">
                ✓
              </span>
              {editingId === entry.id ? (
                <input
                  value={editDraft}
                  maxLength={MAX_ENTRY_LEN}
                  // User-initiated focus (they just clicked to edit this Entry), not an
                  // on-load focus grab, so the a11y autofocus concern doesn't apply.
                  // eslint-disable-next-line jsx-a11y/no-autofocus
                  autoFocus
                  onChange={(event) => {
                    setEditDraft(event.target.value)
                  }}
                  onBlur={() => {
                    commitEdit(entry.id, entry.text)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      commitEdit(entry.id, entry.text)
                    } else if (event.key === 'Escape') {
                      cancelEdit()
                    }
                  }}
                  className="border-ink text-ink min-w-0 flex-1 rounded-[10px] border-[3px] bg-white px-2.5 py-1 text-lg font-semibold outline-none"
                />
              ) : (
                <>
                  <span className="flex-1 text-lg font-semibold">
                    {entry.text}
                  </span>
                  <span className="text-sm opacity-40">
                    {t('flow.submission.chars', { count: entry.text.length })}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      startEdit(entry.id, entry.text)
                    }}
                    disabled={connectionOffline || entry.pending}
                    aria-label={t('flow.submission.editEntry')}
                    className="text-ink flex h-[26px] w-[26px] cursor-pointer items-center justify-center text-base opacity-50 hover:opacity-100 disabled:cursor-default disabled:opacity-20"
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      removeEntry(entry.id)
                    }}
                    disabled={connectionOffline || entry.pending}
                    aria-label={t('flow.submission.removeEntry')}
                    className="border-ink flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-full border-2 bg-black/5 text-lg font-bold disabled:cursor-default disabled:opacity-30"
                  >
                    ×
                  </button>
                </>
              )}
              <span className="text-sm font-bold opacity-40">{index + 1}</span>
            </div>
          ))}

          {canAddMore && (
            <div className="border-ink bg-cream flex items-center gap-3 rounded-2xl border-4 px-4 py-3 shadow-[4px_4px_0_#ffd23f]">
              <span className="border-ink flex h-6 w-6 items-center justify-center rounded-full border-2 text-sm font-bold">
                {myCount + 1}
              </span>
              <input
                value={draft}
                maxLength={MAX_ENTRY_LEN}
                onChange={(event) => {
                  setDraft(event.target.value)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    submitDraft()
                  }
                }}
                placeholder={t('flow.submission.placeholder', {
                  n: myCount + 1,
                })}
                className="text-ink flex-1 bg-transparent text-lg font-semibold outline-none"
              />
              <ChunkyButton
                variant="yellow"
                className="px-3 py-1 text-sm"
                onClick={submitDraft}
                disabled={!draft.trim() || connectionOffline}
              >
                {t('flow.submission.save')}
              </ChunkyButton>
            </div>
          )}

          {!canAddMore && (
            <p className="text-center text-base font-medium opacity-55">
              {t('flow.submission.allDone')}
            </p>
          )}
        </div>

        <div className="flex w-60 flex-none flex-col gap-3.5">
          <Sticker className="p-4 text-center">
            <div className="text-3xl font-bold">
              {myCount} / {limit}
            </div>
            <div className="text-sm font-medium opacity-70">
              {t('flow.submission.yourEntriesIn')}
            </div>
          </Sticker>

          {progress && (
            <Sticker className="p-4">
              <div className="mb-2 text-sm font-bold opacity-55">
                {t('flow.submission.playersDone')}
              </div>
              <div className="flex items-center gap-2">
                <div className="border-ink bg-cream h-2.5 flex-1 overflow-hidden rounded-full border-2">
                  <div
                    className="bg-toy-green h-full"
                    style={{ width: `${String(progressPct)}%` }}
                  />
                </div>
                <span className="text-base font-bold">
                  {progress.doneCount}/{progress.totalPlayers}
                </span>
              </div>
              {waiting.length === 1 && (
                <p className="mt-2 flex items-center gap-1.5 text-sm font-medium opacity-55">
                  {t('flow.submission.waitingOn', { name: waiting[0].name })}
                  <WritingDots />
                </p>
              )}

              {waiting.length > 1 && (
                <div className="mt-2">
                  <p className="flex items-center gap-1.5 text-sm font-bold opacity-55">
                    {t('flow.submission.waitingOnMany', {
                      count: waiting.length,
                    })}
                    <WritingDots />
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {waiting.map((player) => (
                      <span
                        key={player.id}
                        className="border-ink rounded-full border-2 bg-white px-2.5 py-0.5 text-xs font-semibold"
                      >
                        {player.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </Sticker>
          )}

          {hostControls && rosterReady && (
            <ChunkyButton
              className="rounded-2xl border-4 py-3.5 text-xl"
              disabled={connectionOffline}
              onClick={() => {
                actions.startPlay()
              }}
            >
              {t('flow.submission.startPlay')}
            </ChunkyButton>
          )}

          {hostControls && !rosterReady && (
            <div className="flex flex-col gap-2">
              <p className="text-center text-sm font-medium opacity-55">
                {t('flow.submission.startPlayAnywayHint')}
              </p>
              <ChunkyButton
                variant="white"
                className="rounded-2xl border-4 py-2.5 text-base"
                disabled={connectionOffline}
                onClick={() => {
                  actions.startPlay()
                }}
              >
                {t('flow.submission.startPlayAnyway')}
              </ChunkyButton>
            </div>
          )}
        </div>
      </div>

      <div className="mt-6 flex justify-end">
        <button
          type="button"
          onClick={onLeave}
          className="text-base font-semibold underline opacity-60"
        >
          {t('flow.lobby.leave')}
        </button>
      </div>
    </section>
  )
}

/** Live "still writing" typing indicator — three bobbing dots (decorative; respects reduced motion). */
function WritingDots() {
  return (
    <span
      className="writing-dots inline-flex items-center gap-[3px]"
      aria-hidden="true"
    >
      <span className="bg-toy-green h-[5px] w-[5px] [animation:tbtype_1.2s_ease-in-out_infinite] rounded-full" />
      <span className="bg-toy-green h-[5px] w-[5px] [animation:tbtype_1.2s_ease-in-out_infinite] rounded-full [animation-delay:0.2s]" />
      <span className="bg-toy-green h-[5px] w-[5px] [animation:tbtype_1.2s_ease-in-out_infinite] rounded-full [animation-delay:0.4s]" />
    </span>
  )
}

function submissionHandoffTarget(view: GameView): string | null {
  if (view.seatedPlayerIds.length <= 1) {
    return null
  }
  const progress =
    view.stage === 'submission'
      ? rosterSubmissionProgress(view.players, view.submissionProgress)
      : view.submissionProgress
  if (!progress) {
    return null
  }
  const active = view.youId
  const activeProgress = progress.players.find(
    (player) => player.playerId === active,
  )
  if (!activeProgress?.done) {
    return null
  }
  for (const playerId of view.seatedPlayerIds) {
    const playerProgress = progress.players.find(
      (player) => player.playerId === playerId,
    )
    if (playerProgress && !playerProgress.done && playerId !== active) {
      return playerId
    }
  }
  return null
}
