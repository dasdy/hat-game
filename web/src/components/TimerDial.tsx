import { TIMER_DIAL_CIRCUMFERENCE, timerDialOffset } from './timerDialUtils'

interface TimerDialProps {
  size: number
  seconds: number
  stroke: string
  /** When set, dash offset is derived from seconds / totalSeconds. */
  totalSeconds?: number
  /** Explicit dash offset; ignored when totalSeconds is set. */
  offset?: number
}

export default function TimerDial({
  size,
  seconds,
  stroke,
  totalSeconds,
  offset,
}: TimerDialProps) {
  const dashOffset =
    totalSeconds != null
      ? timerDialOffset(seconds, totalSeconds)
      : (offset ?? 0)

  return (
    <div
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
      <div className="text-center">
        <div
          className="leading-none font-bold tabular-nums"
          style={{ fontSize: size * 0.3 }}
        >
          {seconds}
        </div>
      </div>
    </div>
  )
}
