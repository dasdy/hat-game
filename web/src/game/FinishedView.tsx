import { useTranslation } from 'react-i18next'
import { ChunkyButton, Pill, Sticker } from '../toybox/ui'
import type { GameView } from './connection'

interface FinishedViewProps {
  view: GameView
  onLeave: () => void
}

/**
 * FinishedView renders the end-of-game scoreboard (issue 06): the cumulative winner (co-winners
 * on a tie) and each Team's per-Round subtotals. The server owns the result; this view only
 * renders the final `scoreboard` from the snapshot/stage change.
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

  // Free-for-all ranks Players; Teams ranks Teams. Both read the same cumulative/per-Round maps,
  // keyed by Player ID or Team ID respectively (issue 17).
  const isFFA = view.playFormat === 'freeForAll'
  const unitName = (id: string) =>
    isFFA
      ? (view.players.find((player) => player.id === id)?.nickname ?? id)
      : (view.teams.find((team) => team.id === id)?.name ?? id)
  const winnerNames = board.winners.map(unitName)
  const units = isFFA
    ? view.players.map((player) => ({ id: player.id, name: player.nickname }))
    : view.teams.map((team) => ({ id: team.id, name: team.name }))
  // Units sorted by cumulative Score, highest first, so the board reads as a ranking.
  const ranked = [...units].sort(
    (a, b) => (board.cumulative[b.id] ?? 0) - (board.cumulative[a.id] ?? 0),
  )

  return (
    <section className="flex min-h-full flex-col items-center gap-7 px-8 py-10">
      <div className="flex flex-col items-center gap-3 text-center">
        <Pill className="bg-toy-green text-ink text-lg">
          {t('flow.finished.title')}
        </Pill>
        <h1 className="text-3xl font-bold">
          {winnerNames.length > 1
            ? t('flow.finished.coWinners', { teams: winnerNames.join(' & ') })
            : t('flow.finished.winner', { team: winnerNames[0] ?? '' })}
        </h1>
      </div>

      <Sticker className="w-full max-w-md p-5">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="text-xs font-bold tracking-wide uppercase opacity-50">
              <th className="py-1">
                {isFFA ? t('flow.finished.player') : t('flow.finished.team')}
              </th>
              {board.perRound.map((_, index) => (
                <th key={index} className="py-1 text-center">
                  {t('flow.finished.roundShort', { round: index + 1 })}
                </th>
              ))}
              <th className="py-1 text-right">{t('flow.finished.total')}</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((unit) => {
              const isWinner = board.winners.includes(unit.id)
              return (
                <tr
                  key={unit.id}
                  className={`border-ink/10 border-t-2 ${isWinner ? 'font-bold' : 'font-semibold'}`}
                >
                  <td className="py-2">
                    {unit.name}
                    {isWinner && <span className="ml-1">🏆</span>}
                  </td>
                  {board.perRound.map((round, index) => (
                    <td
                      key={index}
                      className="py-2 text-center tabular-nums opacity-70"
                    >
                      {round[unit.id] ?? 0}
                    </td>
                  ))}
                  <td className="py-2 text-right text-xl tabular-nums">
                    {board.cumulative[unit.id] ?? 0}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Sticker>

      <ChunkyButton variant="yellow" className="px-10 py-3" onClick={onLeave}>
        {t('flow.lobby.leave')}
      </ChunkyButton>
    </section>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-5 p-14 text-center">
      {children}
    </section>
  )
}
