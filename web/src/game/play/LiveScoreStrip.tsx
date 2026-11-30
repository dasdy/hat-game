import type { GameView } from '../gameView'
import RunningScoreCard from '../RunningScoreCard'

interface LiveScoreStripProps {
  view: GameView
  isGuesser?: boolean
}

/**
 * Running standings on the live play screens. Shared with the Turn recap via
 * {@link RunningScoreCard}. During a turn only guessers watch it — the
 * describer is busy describing — so an in-turn non-guesser renders nothing.
 */
export default function LiveScoreStrip({
  view,
  isGuesser = false,
}: LiveScoreStripProps) {
  if (!isGuesser) {
    return null
  }
  return <RunningScoreCard view={view} className="w-full max-w-[320px]" />
}
