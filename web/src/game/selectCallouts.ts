import type { RosterPlayer, StatCallout } from './protocol'

/**
 * Finished-screen callout SELECTION (issues 79, 80): decides which of the computed fun-stat callouts
 * actually render. Word-subject awards (fastest/slowest guess, hardest word) always show. Player-
 * subject awards are chosen to reward as many DISTINCT Players as possible, capped at four, so the
 * limelight is spread across the table instead of piling onto one strong Player.
 */

/**
 * How many Player-subject awards to show at most. Word-subject awards are always shown in addition;
 * the cap only bounds the per-Player awards.
 */
const PLAYER_AWARD_CAP = 4

/**
 * Pick which callouts to render. Word-subject awards always show. Player-subject awards are chosen
 * to reward as many DISTINCT Players as possible: walk the roster and, for each not-yet-rewarded
 * Player, take the first available award they win; then fill any remaining slots (up to the cap)
 * with the leftover Player awards in payload order. Co-winners on one award count everyone it names
 * as rewarded, so a slot isn't spent re-crediting them.
 */
export function selectCallouts(
  callouts: StatCallout[],
  players: RosterPlayer[],
): StatCallout[] {
  const isPlayerAward = (c: StatCallout) =>
    c.subjects.some((s) => s.kind === 'player')
  const playerAwards = callouts.filter(isPlayerAward)
  const wordAwards = callouts.filter((c) => !isPlayerAward(c))

  const chosen: StatCallout[] = []
  const usedCodes = new Set<string>()
  const rewarded = new Set<string>()
  const winsFor = (c: StatCallout, playerId: string) =>
    c.subjects.some((s) => s.kind === 'player' && s.playerId === playerId)

  // Coverage pass: one award per still-unrewarded Player, in roster order.
  for (const player of players) {
    if (chosen.length >= PLAYER_AWARD_CAP) break
    if (rewarded.has(player.id)) continue
    const award = playerAwards.find(
      (c) => !usedCodes.has(c.code) && winsFor(c, player.id),
    )
    if (!award) continue
    chosen.push(award)
    usedCodes.add(award.code)
    for (const subject of award.subjects) {
      if (subject.kind === 'player') rewarded.add(subject.playerId)
    }
  }
  // Fill remaining slots with any leftover Player awards (payload order).
  for (const award of playerAwards) {
    if (chosen.length >= PLAYER_AWARD_CAP) break
    if (!usedCodes.has(award.code)) {
      chosen.push(award)
      usedCodes.add(award.code)
    }
  }
  return [...chosen, ...wordAwards]
}
