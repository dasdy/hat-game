import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChunkyButton, CloseIcon } from '../ui/primitives'
import type { MyEntry } from './gameView'
import { MAX_ENTRY_LEN } from './lobbyBounds'

interface SubmissionEntriesProps {
  entries: MyEntry[]
  limit: number
  connectionOffline: boolean
  onSubmit: (text: string) => void
  onEdit: (id: string, text: string) => void
  onRemove: (id: string) => void
}

/**
 * The Player's own Entry column: the list of submitted Entries with inline
 * edit/remove controls (issue 70), the add-new-Entry input, and the "all done"
 * note once the per-Player limit is reached. Owns the draft/edit UI state; the
 * parent view only supplies the current Entries and the command callbacks.
 */
export default function SubmissionEntries({
  entries,
  limit,
  connectionOffline,
  onSubmit,
  onEdit,
  onRemove,
}: SubmissionEntriesProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const myCount = entries.length
  const canAddMore = myCount < limit

  function submitDraft() {
    const text = draft.trim()
    if (!text || !canAddMore) {
      return
    }
    onSubmit(text)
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
      onEdit(id, text)
    }
    cancelEdit()
  }

  function removeEntry(id: string) {
    if (editingId === id) {
      cancelEdit()
    }
    onRemove(id)
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      {entries.map((entry, index) => (
        <div
          key={entry.id}
          className={`border-ink flex items-center gap-3 rounded-2xl border-4 bg-white px-4 py-3 shadow-[4px_4px_0_#2ec27e] ${
            // A not-yet-confirmed optimistic Entry (issue 81) reads as in-flight and can't be
            // edited/removed until its server echo lands.
            entry.pending ? 'opacity-50' : ''
          }`}
        >
          <span className="border-ink bg-toy-green text-ink flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold">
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
              className="border-ink text-ink min-w-0 flex-1 rounded-[10px] border-[3px] bg-white px-2.5 py-1 text-lg font-semibold"
            />
          ) : (
            <>
              <span className="min-w-0 flex-1 text-lg font-semibold [overflow-wrap:anywhere]">
                {entry.text}
              </span>
              <span className="text-ink-muted shrink-0 text-sm whitespace-nowrap max-sm:hidden">
                {t('flow.submission.chars', { count: entry.text.length })}
              </span>
              <button
                type="button"
                onClick={() => {
                  startEdit(entry.id, entry.text)
                }}
                disabled={connectionOffline || entry.pending}
                aria-label={t('flow.submission.editEntry')}
                className="text-ink-muted hover:text-ink flex h-[26px] w-[26px] shrink-0 cursor-pointer items-center justify-center text-base disabled:cursor-default disabled:opacity-20"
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
                className="border-ink flex h-[26px] w-[26px] shrink-0 cursor-pointer items-center justify-center rounded-full border-2 bg-black/5 text-lg font-bold disabled:cursor-default disabled:opacity-30"
              >
                <CloseIcon />
              </button>
            </>
          )}
          <span className="text-ink-muted shrink-0 text-sm font-bold">
            {index + 1}
          </span>
        </div>
      ))}

      {canAddMore && (
        <div className="border-ink bg-cream focus-within:outline-ink flex items-center gap-3 rounded-2xl border-4 px-4 py-3 shadow-[4px_4px_0_#ffd23f] focus-within:outline-[3px] focus-within:outline-offset-[3px]">
          <span className="border-ink flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold">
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
            className="text-ink placeholder:text-ink-muted min-w-0 flex-1 bg-transparent text-lg font-semibold focus:outline-none focus-visible:outline-none"
          />
          <ChunkyButton
            variant="yellow"
            className="shrink-0 px-3 py-1 text-sm"
            onClick={submitDraft}
            disabled={!draft.trim() || connectionOffline}
          >
            {t('flow.submission.save')}
          </ChunkyButton>
        </div>
      )}

      {!canAddMore && (
        <p className="text-ink-muted text-center text-base font-medium">
          {t('flow.submission.allDone')}
        </p>
      )}
    </div>
  )
}
