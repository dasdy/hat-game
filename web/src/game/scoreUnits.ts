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
 * A Player's identity color: their Team's roster color in Teams, or in Free-for-all (and before a
 * Player has a Team) their own roster-order color. Same rule as the boards and RunningScoreCard,
 * so every handoff turns the color that unit carries everywhere else.
 */
export function playerUnitColor(view: GameView, playerId: string): string {
  if (view.playFormat !== 'freeForAll') {
    const teamId = view.players.find((player) => player.id === playerId)?.teamId
    const teamIndex = view.teams.findIndex((team) => team.id === teamId)
    if (teamIndex >= 0) {
      return teamColor(teamIndex)
    }
  }
  const index = view.players.findIndex((player) => player.id === playerId)
  return teamColor(Math.max(0, index))
}

/**
 * The identity color of the unit whose Turn it is: the Team's roster color, or in Free-for-all the
 * Describer's own color.
 */
export function activeUnitColor(view: GameView): string {
  const turn = view.turn
  if (!turn) {
    return teamColor(0)
  }
  if (view.playFormat === 'freeForAll') {
    return playerUnitColor(view, turn.describerId)
  }
  const index = view.teams.findIndex((team) => team.id === turn.teamId)
  return teamColor(Math.max(0, index))
}
