import TimerDial from '../../components/TimerDial'
import { Pill } from '../../ui/primitives'
import type { GameView } from '../connection'
import type { TurnWire } from '../protocol'
import GuesserHeadlines from './GuesserHeadlines'
import LiveScoreStrip from './LiveScoreStrip'
import PlayLeaveButton from './PlayLeaveButton'
import { TurnHud } from './PlayTurnHud'
import { PLAY_GRADIENT } from './playUtils'

export default function GuesserPlayLayout({
  view,
  turn,
  youName,
  describerName,
  teamName,
  isFFA,
  isGuesser,
  remaining,
  roundLabel: banner,
  onLeave,
}: {
  view: GameView
  turn: TurnWire
  youName: string
  describerName: string
  teamName: string
  isFFA: boolean
  isGuesser: boolean
  remaining: number
  roundLabel: string
  onLeave: () => void
}) {
  return (
    <section
      className={`flex min-h-full flex-col items-center justify-center gap-6 p-10 ${PLAY_GRADIENT}`}
    >
      <Pill className="bg-toy-blue text-[17px] text-white">{banner}</Pill>
      <TimerDial
        size={280}
        seconds={remaining}
        stroke="#2ec27e"
        totalSeconds={view.turnDurationSec}
      />
      <GuesserHeadlines
        youName={youName}
        describerName={describerName}
        teamName={teamName}
        isFFA={isFFA}
        isGuesser={isGuesser}
      />
      <TurnHud hatSize={view.hatSize} turnScore={view.turnScore ?? 0} />
      <LiveScoreStrip
        view={view}
        turn={turn}
        variant="inTurn"
        isFFA={isFFA}
        isGuesser={isGuesser}
      />
      <PlayLeaveButton onLeave={onLeave} />
    </section>
  )
}
