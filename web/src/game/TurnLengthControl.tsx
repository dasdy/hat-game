import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  MAX_TURN_DURATION_SEC,
  MIN_TURN_DURATION_SEC,
  TURN_DURATION_STEP_SEC,
} from './lobbyBounds'
import { ruleKeyForRound } from './play/playUtils'
import type { Round2Mode, TurnDurationsSec } from './protocol'
import {
  DEFAULT_TURN_DURATION_SEC,
  DEFAULT_TURN_DURATIONS_SEC,
} from './turnDurations'

const ROUNDS = [1, 2, 3] as const

const SLIDER_STOPS: number[] = []
for (
  let sec = MIN_TURN_DURATION_SEC;
  sec <= MAX_TURN_DURATION_SEC;
  sec += TURN_DURATION_STEP_SEC
) {
  SLIDER_STOPS.push(sec)
}

function roundEmoji(round: number, round2Mode: Round2Mode): string {
  if (round === 2) {
    return round2Mode === 'drawing' ? '✏️' : '🎭'
  }
  return round === 3 ? '⚡' : '🗣️'
}

/**
 * The three per-Round Turn lengths as one compact row of pills (issue 85). Shared by the lobby
 * settings bar and the in-Play info panel; `currentRound` highlights the Round being played.
 */
export function TurnLengthsChip({
  turnDurationsSec,
  round2Mode,
  currentRound,
  className = '',
}: {
  turnDurationsSec: TurnDurationsSec
  round2Mode: Round2Mode
  currentRound?: number
  className?: string
}) {
  const { t } = useTranslation()
  return (
    <span className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {ROUNDS.map((round, i) => {
        const label = `${t('flow.play.roundBanner', { round })} · ${t(ruleKeyForRound(round, round2Mode))}`
        const current = currentRound === round
        const faded = currentRound !== undefined && !current
        return (
          <span
            key={round}
            title={label}
            aria-label={`${label}: ${t('flow.lobby.turnLengthSec', { count: turnDurationsSec[i] })}`}
            aria-current={current || undefined}
            className={`border-ink flex items-center gap-1 rounded-xl border-[3px] px-2 py-1 font-bold whitespace-nowrap tabular-nums ${
              current ? 'bg-toy-yellow' : 'bg-white'
            } ${faded ? 'text-ink-muted' : ''}`}
          >
            {/* Other Rounds step back: muted label, faded emoji. The text stays solid for AA. */}
            <span
              aria-hidden
              className={`text-[0.85em] ${faded ? 'opacity-50' : ''}`}
            >
              {roundEmoji(round, round2Mode)}
            </span>
            {t('flow.lobby.turnLengthSec', { count: turnDurationsSec[i] })}
          </span>
        )
      })}
    </span>
  )
}

/**
 * The lobby's per-Round Turn length setting (issue 85, prototype C): a summary chip in the
 * settings bar (the settings row supplies the label). The Host taps Edit to open a popover with one slider per Round; the edits stay a
 * local draft and are sent as one `updateSettings` on Done (Escape discards them). Non-Hosts,
 * and everyone after roster lock, see the chip only.
 */
export default function TurnLengthControl({
  turnDurationsSec,
  round2Mode,
  hostControls,
  onCommit,
}: {
  turnDurationsSec: TurnDurationsSec
  round2Mode: Round2Mode
  hostControls: boolean
  onCommit: (turnDurationsSec: TurnDurationsSec) => void
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<TurnDurationsSec | null>(null)
  // Losing host controls mid-edit (roster lock, host transfer) drops the draft unsent.
  if (!hostControls && draft !== null) {
    setDraft(null)
  }
  const open = hostControls && draft !== null
  const dialogRef = useRef<HTMLDivElement>(null)

  // In the lg host rail the editor opens in flow inside a scrolling column, so bring it into view.
  useEffect(() => {
    const dialog = dialogRef.current
    // jsdom has no scrollIntoView.
    if (open && dialog && typeof dialog.scrollIntoView === 'function') {
      dialog.scrollIntoView({ block: 'nearest' })
    }
  }, [open])

  const chip = (
    <TurnLengthsChip
      turnDurationsSec={draft ?? turnDurationsSec}
      round2Mode={round2Mode}
    />
  )

  // Escape discards the draft, as GameInfoDrawer closes on Escape. It listens in the capture
  // phase and marks the event handled, so the phone rules sheet around it stays open.
  useEffect(() => {
    if (!open) {
      return
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setDraft(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const finish = () => {
    if (draft?.some((sec, i) => sec !== turnDurationsSec[i])) {
      onCommit(draft)
    }
    setDraft(null)
  }

  return (
    <div className="relative">
      {hostControls ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            if (open) {
              finish()
            } else {
              setDraft(turnDurationsSec)
            }
          }}
          className="flex cursor-pointer flex-wrap items-center gap-2 text-lg"
        >
          {chip}
          <span className="border-ink bg-toy-yellow rounded-xl border-[3px] px-2 py-1 text-sm font-bold">
            {open
              ? t('flow.lobby.turnLengthDone')
              : t('flow.lobby.turnLengthEdit')}
          </span>
        </button>
      ) : (
        <div className="text-lg">{chip}</div>
      )}
      {draft && (
        <div
          ref={dialogRef}
          role="dialog"
          aria-label={t('flow.lobby.turnLengthPerRound')}
          className="border-ink z-20 mt-3 w-full rounded-[22px] border-[5px] bg-white p-4 shadow-[6px_6px_0_#1a1a2e] sm:absolute sm:bottom-full sm:left-0 sm:mt-0 sm:mb-3 sm:w-[360px] lg:static lg:mt-3 lg:mb-2 lg:w-full"
        >
          <div className="text-sm font-bold">
            {t('flow.lobby.turnLengthPerRound')}
          </div>
          <p className="text-ink-muted mb-3 text-[13px] font-medium">
            {t('flow.lobby.turnLengthTip')}
          </p>
          {ROUNDS.map((round, i) => {
            const name = t(ruleKeyForRound(round, round2Mode))
            return (
              <label key={round} className="mb-3 block">
                <span className="flex items-baseline justify-between">
                  <span className="font-bold">
                    <span aria-hidden>{roundEmoji(round, round2Mode)} </span>
                    {t('flow.play.roundBanner', { round })} · {name}
                  </span>
                  <span className="text-xl font-bold tabular-nums">
                    {t('flow.lobby.turnLengthSec', { count: draft[i] })}
                  </span>
                </span>
                <input
                  type="range"
                  min={MIN_TURN_DURATION_SEC}
                  max={MAX_TURN_DURATION_SEC}
                  step={TURN_DURATION_STEP_SEC}
                  value={draft[i]}
                  onChange={(event) => {
                    const next = [...draft] as [number, number, number]
                    next[i] = Number(event.target.value)
                    setDraft(next)
                  }}
                  className="accent-ink w-full cursor-pointer"
                />
                <span
                  aria-hidden
                  className="text-ink-muted flex justify-between text-[13px] font-semibold"
                >
                  {SLIDER_STOPS.map((sec) => (
                    <span key={sec}>{sec}</span>
                  ))}
                </span>
              </label>
            )
          })}
          <button
            type="button"
            onClick={() => {
              setDraft(DEFAULT_TURN_DURATIONS_SEC)
            }}
            className="text-ink-muted cursor-pointer text-sm font-semibold underline"
          >
            {t('flow.lobby.turnLengthReset', {
              count: DEFAULT_TURN_DURATION_SEC,
            })}
          </button>
        </div>
      )}
    </div>
  )
}
