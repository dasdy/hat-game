import type { GameView } from '../connection'
import RunningScoreCard from '../RunningScoreCard'

interface LiveScoreStripProps {
  view: GameView
  variant: 'awaiting' | 'inTurn'
  isGuesser?: boolean
}

/**
 * Running standings on the live play screens. Shared with the Turn recap via
 * {@link RunningScoreCard}. During a turn only guessers watch it — the
 * describer is busy describing — so an in-turn non-guesser renders nothing.
 */
export default function LiveScoreStrip({
  view,
  variant,
  isGuesser = false,
}: LiveScoreStripProps) {
  if (variant === 'inTurn' && !isGuesser) {
    return null
  }
  return <RunningScoreCard view={view} className="w-full max-w-[320px]" />
}
