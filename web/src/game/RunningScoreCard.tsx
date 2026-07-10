import { useTranslation } from 'react-i18next'
import type { GameView } from './gameView'
import { teamColor } from './teamColors'

/**
 * Running standings for the current game — used in the Turn recap sidebar and
 * in the guesser's live play view. Ranks every team (or every player in
 * Free-for-all) by score; the leader is emphasized and the unit whose turn it
 * is gets an underline. Identity colors match the intermission and finished
 * boards (assigned by roster order via {@link teamColor}).
 */
export default function RunningScoreCard({
  view,
  className = '',
}: {
  view: GameView
  className?: string
}) {
  const { t } = useTranslation()
  const isFFA = view.playFormat === 'freeForAll'
  const activeUnitId = isFFA ? view.turn?.describerId : view.turn?.teamId

  const units = isFFA
    ? view.players.map((player, index) => ({
        id: player.id,
        name: player.nickname,
        color: teamColor(index),
        score: view.scores[player.id] ?? 0,
      }))
    : view.teams.map((team, index) => ({
        id: team.id,
        name: team.name,
        color: teamColor(index),
        score: view.scores[team.id] ?? 0,
      }))
  const ranked = [...units].sort((a, b) => b.score - a.score)
  // Only crown a leader when one unit is genuinely ahead. At the start (and on any
  // tie for first) every score matches, so emphasizing the first-listed row would
  // just make the rows look mismatched — keep them uniform instead.
  const hasLeader =
    ranked[0]?.score > 0 &&
    (ranked.length < 2 || ranked[0].score > ranked[1].score)

  return (
    <div
      className={`border-ink bg-toy-red rounded-[22px] border-[5px] p-[18px] text-white shadow-[6px_6px_0_#1a1a2e] ${className}`}
    >
      <div className="text-center text-sm font-bold opacity-85">
        {t('flow.recap.runningScore')}
      </div>
      <ul className="mt-3 flex flex-col gap-1">
        {ranked.map((unit, i) => {
          const isLeader = hasLeader && i === 0
          const isActive = unit.id === activeUnitId
          return (
            <li
              key={unit.id}
              className={`flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 ${isLeader ? 'bg-white/15' : ''}`}
            >
              <span className="border-ink flex h-4 w-4 flex-none items-center justify-center rounded-full border-2 bg-white">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: unit.color }}
                />
              </span>
              <span
                className={`flex-1 truncate text-left text-sm font-semibold ${isLeader ? '' : 'opacity-85'}`}
              >
                {unit.name}
              </span>
              <span
                className={`font-bold tabular-nums ${isLeader ? 'text-[26px]' : 'text-xl opacity-85'} ${isActive ? 'underline decoration-4 underline-offset-2' : ''}`}
              >
                {unit.score}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
