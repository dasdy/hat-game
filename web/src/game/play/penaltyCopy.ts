import type { PenaltyMode } from '../protocol'

// Easy mode reframes the rule-break button as a frictionless discard (issue 69, ADR 0014).
export function penaltyCopy(penaltyMode: PenaltyMode) {
  return penaltyMode === 'easy'
    ? { label: 'flow.play.discard', hint: 'flow.play.discardHint' }
    : { label: 'flow.play.penalty', hint: 'flow.play.penaltyHint' }
}
