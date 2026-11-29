import { teamColor } from './teamColors'
import type { GameView } from './gameView'

/** One scoreboard column's identity: a Team (with its member chips) or, in Free-for-all, a Player. */
export interface ScoreUnit {
  id: string
  name: string
  /** Team members, shown as chips above the bar. Absent in Free-for-all (a unit is one Player). */
  chips?: { id: string; text: string }[]
}

/**
 * The ordered scoreboard units for a view: Players in Free-for-all, else Teams with member chips.
 * Shared by the intermission and finished boards and the Turn changeover so they stay in lockstep (issue 63). Callers
 * apply colors and scores themselves (the intermission colors by roster order, the finished board
 * by rank), so this returns only the stable identity of each column.
 */
export function scoreUnits(view: GameView): ScoreUnit[] {
  if (view.playFormat === 'freeForAll') {
    return view.players.map((player) => ({
      id: player.id,
      name: player.nickname,
    }))
  }
  return view.teams.map((team) => ({
    id: team.id,
    name: team.name,
    chips: view.players
      .filter((player) => player.teamId === team.id)
      .map((player) => ({ id: player.id, text: player.nickname })),
  }))
}

/**
 * The identity color of the unit whose Turn it is: the Team's roster color, or in Free-for-all the
 * Describer's own color. Same roster-order rule as the boards and RunningScoreCard, so the
 * changeover screen turns the color that unit carries everywhere else.
 */
export function activeUnitColor(view: GameView): string {
  const turn = view.turn
  if (!turn) {
    return teamColor(0)
  }
  const index =
    view.playFormat === 'freeForAll'
      ? view.players.findIndex((player) => player.id === turn.describerId)
      : view.teams.findIndex((team) => team.id === turn.teamId)
  return teamColor(Math.max(0, index))
}
