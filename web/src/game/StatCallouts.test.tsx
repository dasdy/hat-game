import { describe, expect, it } from 'vitest'
import { selectCallouts } from './selectCallouts'
import type { RosterPlayer, StatCallout } from './protocol'

// Verifies the Finished-screen callout SELECTION (not layout): word-subject awards always show, and
// player-subject awards are chosen to reward as many DISTINCT Players as possible, capped at four.

function player(id: string): RosterPlayer {
  return { id, nickname: id, teamId: 't1', isHost: false, connected: true }
}

function playerAward(code: string, ...ids: string[]): StatCallout {
  return {
    code,
    subjects: ids.map((id) => ({ kind: 'player', playerId: id })),
    value: 1,
    valueFormat: 'count',
  }
}

function wordAward(code: string, text: string): StatCallout {
  return {
    code,
    subjects: [{ kind: 'entry', text }],
    value: 1000,
    valueFormat: 'durationMs',
  }
}

const codes = (callouts: StatCallout[]) => callouts.map((c) => c.code)

describe('selectCallouts', () => {
  it('always keeps every word-subject award', () => {
    const shown = selectCallouts(
      [
        wordAward('fastestGuess', 'a'),
        wordAward('slowestGuess', 'b'),
        wordAward('hardestWord', 'c'),
      ],
      [player('p1')],
    )
    expect(codes(shown)).toEqual([
      'fastestGuess',
      'slowestGuess',
      'hardestWord',
    ])
  })

  it('prefers awards that reward as-yet-unrewarded Players (roster order)', () => {
    // p1 wins bestDescriber AND quickest; p2 wins only sharpest. Coverage should credit p1 via the
    // first award it wins, then reach p2 with sharpest — so both Players are rewarded.
    const shown = selectCallouts(
      [
        playerAward('bestDescriber', 'p1'),
        playerAward('quickestDescriber', 'p1'),
        playerAward('sharpestGuesser', 'p2'),
      ],
      [player('p1'), player('p2')],
    )
    // Coverage pass picks bestDescriber (p1) then sharpestGuesser (p2); quickest fills the leftover.
    expect(codes(shown).slice(0, 2)).toEqual([
      'bestDescriber',
      'sharpestGuesser',
    ])
    expect(codes(shown)).toContain('quickestDescriber')
  })

  it('caps player awards at four but keeps all word awards on top of that', () => {
    // Five distinct player awards (one hypothetical extra) → only four survive; word award stays.
    const shown = selectCallouts(
      [
        playerAward('bestDescriber', 'p1'),
        playerAward('quickestDescriber', 'p2'),
        playerAward('sharpestGuesser', 'p3'),
        playerAward('hardestWorker', 'p4'),
        playerAward('mysteryAward', 'p5'),
        wordAward('fastestGuess', 'w'),
      ],
      ['p1', 'p2', 'p3', 'p4', 'p5'].map(player),
    )
    const playerCodes = codes(shown).filter((c) => c !== 'fastestGuess')
    expect(playerCodes).toHaveLength(4)
    expect(codes(shown)).toContain('fastestGuess')
  })

  it('spreads the new award dimensions to Players a dominant Player would otherwise starve', () => {
    // p1 sweeps every "positive describing" award; the new Butterfingers/Lightning Guesser dimensions
    // are the only way p2 and p3 get any limelight. Coverage must reach them before re-crediting p1.
    const shown = selectCallouts(
      [
        playerAward('bestDescriber', 'p1'),
        playerAward('quickestDescriber', 'p1'),
        playerAward('hardestWorker', 'p1'),
        playerAward('wordMachine', 'p1'),
        playerAward('lightningGuesser', 'p2'),
        playerAward('butterfingers', 'p3'),
      ],
      ['p1', 'p2', 'p3'].map(player),
    )
    expect(codes(shown)).toContain('lightningGuesser')
    expect(codes(shown)).toContain('butterfingers')
    // Coverage rewards three DISTINCT Players (one award each) before any filler re-credits p1.
    expect(codes(shown).slice(0, 3)).toEqual([
      'bestDescriber',
      'lightningGuesser',
      'butterfingers',
    ])
  })

  it('covers co-winners together without spending an extra slot', () => {
    // bestDescriber names p1 & p2 as co-winners; both count as rewarded, freeing slots for p3/p4.
    const shown = selectCallouts(
      [
        playerAward('bestDescriber', 'p1', 'p2'),
        playerAward('quickestDescriber', 'p1'),
        playerAward('sharpestGuesser', 'p3'),
        playerAward('hardestWorker', 'p4'),
      ],
      ['p1', 'p2', 'p3', 'p4'].map(player),
    )
    // All four fit under the cap; coverage order reaches p3 and p4 before filler.
    expect(codes(shown).slice(0, 3)).toEqual([
      'bestDescriber',
      'sharpestGuesser',
      'hardestWorker',
    ])
  })
})
