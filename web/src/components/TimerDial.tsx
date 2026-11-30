import { useTranslation } from 'react-i18next'
import { TIMER_DIAL_CIRCUMFERENCE, timerDialOffset } from './timerDialUtils'

/** The dial switches to its low-time state at this many seconds left. */
export const LOW_TIME_SECONDS = 10

interface TimerDialProps {
  size: number
  seconds: number
  stroke: string
  /** When set, dash offset is derived from seconds / totalSeconds. */
  totalSeconds?: number
  /** Explicit dash offset; ignored when totalSeconds is set. */
  offset?: number
}

/**
 * The low-time state does not lean on color: the caller's stroke stays (One Job Rule), and the
 * cue is a paper disc with an ink border and lift behind a bigger numeral. With motion allowed,
 * the disc pops in once, the numeral knocks each second, and zero buzzes once.
 *
 * role="timer" is implicitly aria-live="off", so screen readers can query the time but are not
 * spammed every second. The spoken milestones come from TurnClockAnnouncer, which outlives the
 * dial when the Turn ends.
 */
export default function TimerDial({
  size,
  seconds,
  stroke,
  totalSeconds,
  offset,
}: TimerDialProps) {
  const { t } = useTranslation()
  const dashOffset =
    totalSeconds != null
      ? timerDialOffset(seconds, totalSeconds)
      : (offset ?? 0)
  const low = seconds <= LOW_TIME_SECONDS
  const border = size >= 150 ? 5 : size >= 100 ? 4 : 3
  const lift = size >= 150 ? 4 : 3

  return (
    <div
      role="timer"
      aria-label={t('flow.play.timeLeft', { count: seconds })}
      data-low-time={low || undefined}
      className="relative flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90">
        <circle
          cx="50"
          cy="50"
          r="44"
          fill="none"
          stroke="#1a1a2e"
          strokeWidth="9"
          opacity="0.12"
        />
        <circle
          cx="50"
          cy="50"
          r="44"
          fill="none"
          stroke={stroke}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={String(TIMER_DIAL_CIRCUMFERENCE)}
          strokeDashoffset={dashOffset}
        />
      </svg>
      {low && (
        <div
          aria-hidden="true"
          className="border-ink absolute inset-[17%] rounded-full bg-white motion-safe:[animation:tbpop_320ms_cubic-bezier(0.16,1,0.3,1)] motion-reduce:[animation:tbfade_200ms_ease-out]"
          style={{
            borderWidth: border,
            boxShadow: `${String(lift)}px ${String(lift)}px 0 #1a1a2e`,
          }}
        />
      )}
      <div
        aria-hidden="true"
        className={`relative text-center ${
          seconds === 0 ? 'motion-safe:[animation:tbbuzz_420ms_ease-out]' : ''
        }`}
      >
        <div
          // Keyed on the second so the knock replays on every tick in the low-time window.
          key={low ? seconds : 'calm'}
          className={`leading-none font-bold tabular-nums ${
            low
              ? 'motion-safe:[animation:tbknock_300ms_cubic-bezier(0.16,1,0.3,1)]'
              : ''
          }`}
          style={{ fontSize: size * (low ? 0.36 : 0.3) }}
        >
          {seconds}
        </div>
      </div>
    </div>
  )
}
