import type { GameView } from './gameView'

/** Top-level Play UI route derived from folded GameView state (issue 39). */
export type PlayRoute =
  | 'intermission'
  | 'recap'
  | 'awaitingStart'
  | 'inProgress'
  | 'loading'

/** playRoute picks the PlayView branch from stable turn.phase and intermission state. */
export function playRoute(view: GameView): PlayRoute {
  if (view.intermissionDeadline != null) {
    return 'intermission'
  }
  const phase = view.turn?.phase
  if (phase === 'recap') {
    return 'recap'
  }
  if (phase === 'awaitingStart') {
    return 'awaitingStart'
  }
  if (phase === 'inProgress') {
    return 'inProgress'
  }
  return 'loading'
}
