import { useTranslation } from 'react-i18next'
import Centered from '../components/Centered'
import { ChunkyButton, Pill } from '../ui/primitives'
import { ScoreColumn } from './ScoreColumn'
import { teamColor } from './teamColors'
import type { GameView } from './connection'

interface FinishedViewProps {
  view: GameView
  onLeave: () => void
}

/**
 * FinishedView renders the end-of-game scoreboard (issue 06, 38): bar-chart columns with
 * per-Round breakdown under each unit (Team or Player).
 */
export default function FinishedView({ view, onLeave }: FinishedViewProps) {
  const { t } = useTranslation()
  const board = view.scoreboard

  if (!board) {
    return (
      <Centered>
        <p className="text-xl font-bold">{t('flow.play.loading')}</p>
      </Centered>
    )
  }

  const isFFA = view.playFormat === 'freeForAll'
  const unitName = (id: string) =>
    isFFA
      ? (view.players.find((player) => player.id === id)?.nickname ?? id)
      : (view.teams.find((team) => team.id === id)?.name ?? id)
  const winnerNames = board.winners.map(unitName)
  const units = isFFA
    ? view.players.map((player) => ({ id: player.id, name: player.nickname }))
    : view.teams.map((team) => ({ id: team.id, name: team.name }))
  const ranked = [...units].sort(
    (a, b) => (board.cumulative[b.id] ?? 0) - (board.cumulative[a.id] ?? 0),
  )
  const maxTotal = Math.max(
    1,
    ...ranked.map((u) => board.cumulative[u.id] ?? 0),
  )
  const maxHeight = 218

  return (
    <section className="flex min-h-full flex-col items-center gap-7 px-8 py-10">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="[animation:tbbob_2.4s_ease-in-out_infinite] text-[52px]">
          🏆
        </div>
        <Pill className="bg-toy-green text-ink text-lg">
          {t('flow.finished.title')}
        </Pill>
        <h1 className="text-3xl font-bold">
          {winnerNames.length > 1
            ? t('flow.finished.coWinners', { teams: winnerNames.join(' & ') })
            : t('flow.finished.winner', { team: winnerNames[0] ?? '' })}
        </h1>
      </div>

      <div className="flex flex-wrap items-end justify-center gap-[18px]">
        {ranked.map((unit, index) => {
          const total = board.cumulative[unit.id] ?? 0
          const breakdown = board.perRound
            .map((round) => round[unit.id] ?? 0)
            .join(' · ')
          const isWinner = board.winners.includes(unit.id)
          return (
            <ScoreColumn
              key={unit.id}
              label={`${unit.name}${isWinner ? ' 🏆' : ''}`}
              color={teamColor(index)}
              score={total}
              height={Math.max(72, (total / maxTotal) * maxHeight)}
              breakdown={breakdown}
            />
          )
        })}
      </div>

      <ChunkyButton variant="yellow" className="px-10 py-3" onClick={onLeave}>
        {t('flow.lobby.leave')}
      </ChunkyButton>
    </section>
  )
}
