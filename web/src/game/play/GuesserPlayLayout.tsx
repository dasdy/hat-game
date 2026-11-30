import TimerDial from '../../components/TimerDial'
import { SM_QUERY, useMediaQuery } from '../../ui/useMediaQuery'
import { currentTurnDurationSec, type GameView } from '../gameView'
import GuesserHeadlines from './GuesserHeadlines'
import LiveScoreStrip from './LiveScoreStrip'
import PlayLeaveButton from './PlayLeaveButton'
import { TurnTally } from './PlayTurnHud'
import { PLAY_GRADIENT } from './playUtils'

export default function GuesserPlayLayout({
  view,
  youName,
  describerName,
  teamName,
  isFFA,
  isGuesser,
  remaining,
  onLeave,
}: {
  view: GameView
  youName: string
  describerName: string
  teamName: string
  isFFA: boolean
  isGuesser: boolean
  remaining: number
  onLeave: () => void
}) {
  const roomy = useMediaQuery(SM_QUERY)
  // The Round and the Hat count ride in the play top bar (PlayFrame), not here.
  return (
    <section
      className={`flex flex-col items-center justify-center gap-5 px-4 py-6 sm:gap-6 sm:p-10 ${PLAY_GRADIENT}`}
    >
      <TimerDial
        size={roomy ? 280 : 200}
        seconds={remaining}
        stroke="#2ec27e"
        totalSeconds={currentTurnDurationSec(view)}
      />
      <GuesserHeadlines
        youName={youName}
        describerName={describerName}
        teamName={teamName}
        isFFA={isFFA}
        isGuesser={isGuesser}
      />
      <TurnTally turnScore={view.turnScore ?? 0} />
      <LiveScoreStrip view={view} isGuesser={isGuesser} />
      <PlayLeaveButton onLeave={onLeave} />
    </section>
  )
}
