import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LOW_TIME_SECONDS } from '../../components/TimerDial'
import type { GameView } from '../gameView'
import { playRoute } from '../playPhase'
import { useCountdown } from './playUtils'

/** Seconds-left marks that are spoken once per running clock. */
const SPOKEN_MARKS: readonly number[] = [LOW_TIME_SECONDS, 5]

/**
 * TurnClockAnnouncer is the Turn clock's screen-reader voice: one polite live region that speaks
 * "10 seconds left", "5 seconds left", and the recap's "Time!" when the clock runs out.
 *
 * It sits above PlayView's route switch on purpose. The Timer Dial unmounts the moment the Turn
 * ends into recap, so a live region inside it would be torn down before it could announce the end.
 * The region is always mounted and only its text changes, which is what makes screen readers
 * pick the change up.
 */
export default function TurnClockAnnouncer({ view }: { view: GameView }) {
  const { t } = useTranslation()
  const route = playRoute(view)
  const deadline = route === 'inProgress' ? view.turn?.deadline : undefined
  const remaining = useCountdown(deadline, view.clockOffsetMs)
  const [message, setMessage] = useState('')
  // Marks already spoken for the current deadline. A carried-over Turn (ADR 0016) gets a new
  // deadline, so its marks are spoken afresh.
  const spoken = useRef<{ deadline?: number; marks: Set<number> }>({
    marks: new Set(),
  })
  const prevRoute = useRef(route)

  useEffect(() => {
    if (deadline == null) {
      return
    }
    if (spoken.current.deadline !== deadline) {
      spoken.current = { deadline, marks: new Set() }
      setMessage('')
    }
    const mark = SPOKEN_MARKS.find(
      (m) => remaining <= m && remaining > 0 && !spoken.current.marks.has(m),
    )
    if (mark == null) {
      return
    }
    // A late join or reconnect inside the window speaks only the nearest mark, not every one.
    for (const m of SPOKEN_MARKS) {
      if (m >= remaining) {
        spoken.current.marks.add(m)
      }
    }
    setMessage(t('flow.play.timeLeft', { count: remaining }))
  }, [deadline, remaining, t])

  const recapReason = view.turnRecap?.reason
  useEffect(() => {
    const from = prevRoute.current
    prevRoute.current = route
    if (
      from === 'inProgress' &&
      route === 'recap' &&
      recapReason !== 'hatEmpty'
    ) {
      setMessage(t('flow.recap.time'))
    }
  }, [route, recapReason, t])

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="sr-only"
    >
      {message}
    </div>
  )
}
