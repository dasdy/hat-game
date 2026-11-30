import { useTranslation } from 'react-i18next'
import type { GameView } from './gameView'
import { teamColor } from './teamColors'

/**
 * Running standings for the current game — used in the Turn recap sidebar and
 * in the guesser's live play view. Ranks every team (or every player in
 * Free-for-all) by score; the leader is emphasized and the unit whose turn it
 * is gets an underline. The viewer's own unit carries a written "Your team" /
 * "You" tag under the name, so it is never marked by decoration alone and a long
 * locale cannot break the narrow score row.
 *
 * The card is paper: each unit's identity lives in its chip, colored by roster
 * order via {@link teamColor} like the intermission and finished boards, so no
 * Team's chip can vanish into a fill of its own color.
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
  const youUnitId = isFFA
    ? view.youId
    : view.players.find((player) => player.id === view.youId)?.teamId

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
      className={`border-ink text-ink rounded-[22px] border-[5px] bg-white p-[18px] shadow-[6px_6px_0_#1a1a2e] ${className}`}
    >
      <div className="text-center text-sm font-bold tracking-wide uppercase opacity-85">
        {t('flow.recap.runningScore')}
      </div>
      <ul
        aria-label={t('flow.recap.runningScore')}
        className="mt-3 flex flex-col gap-1"
      >
        {ranked.map((unit, i) => {
          const isLeader = hasLeader && i === 0
          const isActive = unit.id === activeUnitId
          const isYours = Boolean(youUnitId) && unit.id === youUnitId
          return (
            <li
              key={unit.id}
              className={`flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 ${isLeader ? 'bg-cream' : ''}`}
            >
              <span
                aria-hidden
                className="border-ink h-5 w-5 flex-none rounded-full border-[3px]"
                style={{ backgroundColor: unit.color }}
              />
              {/*
                Tag stacks under the name so a long locale ("Твоя команда") cannot shove the
                score or clip the row in the narrow recap sidebar / live strip (issue 149).
              */}
              <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                <span
                  className={`max-w-full truncate text-left text-sm font-semibold ${isLeader ? '' : 'opacity-85'}`}
                >
                  {unit.name}
                </span>
                {isYours && (
                  <span className="border-ink bg-cream max-w-full truncate rounded-md border-2 px-1.5 text-[11px] leading-4 font-bold tracking-wide uppercase">
                    {isFFA
                      ? t('flow.recap.youTag')
                      : t('flow.recap.yourTeamTag')}
                  </span>
                )}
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
