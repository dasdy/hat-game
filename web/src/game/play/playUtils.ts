import { useEffect, useState } from 'react'
import type { TFunction } from 'i18next'
import type { GameView } from '../connection'
import type { TurnWire } from '../protocol'

export const PLAY_GRADIENT =
  '[background:radial-gradient(circle_at_50%_32%,#fff,#fff6e0)]'

const roundRuleKeys: Record<number, string> = {
  1: 'flow.play.ruleAlias',
  2: 'flow.play.ruleCharades',
  3: 'flow.play.ruleOneWord',
}

export function computeRemaining(deadline: number | undefined): number {
  if (deadline == null) {
    return 0
  }
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
}

export function useCountdown(deadline: number | undefined): number {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (deadline == null) {
      return
    }
    const id = window.setInterval(() => {
      setTick((tick) => tick + 1)
    }, 250)
    return () => {
      window.clearInterval(id)
    }
  }, [deadline])
  return computeRemaining(deadline)
}

export function ruleKeyForView(view: GameView): string {
  return view.round === 2 && view.round2Mode === 'drawing'
    ? 'flow.play.ruleDrawing'
    : (roundRuleKeys[view.round] ?? roundRuleKeys[1])
}

export function roundLabel(view: GameView, t: TFunction): string {
  const ruleKey = ruleKeyForView(view)
  return `${t('flow.play.roundBanner', { round: view.round })} · ${t(ruleKey)}`
}

export function activeTeamForTurn(view: GameView, turn: TurnWire) {
  return view.teams.find((team) => team.id === turn.teamId)
}
