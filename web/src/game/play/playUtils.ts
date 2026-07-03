import { useEffect, useState } from 'react'
import type { TFunction } from 'i18next'
import type { GameView } from '../gameView'

export const PLAY_GRADIENT =
  '[background:radial-gradient(circle_at_50%_32%,#fff,#fff6e0)]'

const roundRuleKeys: Record<number, string> = {
  1: 'flow.play.ruleAlias',
  2: 'flow.play.ruleCharades',
  3: 'flow.play.ruleOneWord',
}

export function computeRemaining(
  deadline: number | undefined,
  clockOffsetMs = 0,
): number {
  if (deadline == null) {
    return 0
  }
  // clockOffsetMs (serverTime − Date.now()) shifts our local clock onto the server's, so a
  // server-owned deadline counts down from the right value even when the local clock drifts.
  const serverNow = Date.now() + clockOffsetMs
  return Math.max(0, Math.ceil((deadline - serverNow) / 1000))
}

/**
 * useCountdown renders the countdown to a server-owned deadline. The server is the timer
 * authority (ADR 0002); this only re-derives the remaining seconds locally so the display ticks,
 * and stays consistent across clients because every client counts down to the same timestamp.
 * A 250 ms interval balances smooth dial updates with test stability (fake timers advance in
 * coarse steps; sub-second polling would require more timer churn in Vitest).
 */
export function useCountdown(
  deadline: number | undefined,
  clockOffsetMs = 0,
): number {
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
  return computeRemaining(deadline, clockOffsetMs)
}

export function ruleKeyForView(view: GameView): string {
  return view.round === 2 && view.round2Mode === 'drawing'
    ? 'flow.play.ruleDrawing'
    : (roundRuleKeys[view.round] ?? roundRuleKeys[1])
}

/**
 * i18n key for a rule's hint text. Every rule key has a matching `<key>Hint` companion, so the
 * suffix is composed with one template-literal pattern here rather than repeating
 * `` `${ruleKey}Hint` `` at each call site.
 */
export function ruleHintKey(ruleKey: string): string {
  return `${ruleKey}Hint`
}

export function roundLabel(view: GameView, t: TFunction): string {
  const ruleKey = ruleKeyForView(view)
  return `${t('flow.play.roundBanner', { round: view.round })} · ${t(ruleKey)}`
}
