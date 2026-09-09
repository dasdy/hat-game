import { describe, expect, it } from 'vitest'
import { dealAssignments } from './lobbyCommands'
import type { LocalPlayer } from './types'
import type { TeamWire } from '../../game/protocol'
import type { ShuffleFn } from './util'
import fixtureRaw from '../../../../testdata/team_deal_cases.json?raw'

// The shared fixture is read at test time by both this test and the server
// (server.TestDealAssignmentsMatchesFixture). The two engines deal independently, so a case added
// here is checked on both sides and neither can drift into a different split.
interface TeamDealCase {
  name: string
  playerCount: number
  teamCount: number
  /** Per Team in roster order, the indices of the Players dealt onto it. */
  teams: number[][]
}

const fixture = JSON.parse(fixtureRaw) as { cases: TeamDealCase[] }

// Identity: the deal's determinism seam (ADR 0015), matching the Go side's identityOrderShuffle.
const identity: ShuffleFn = (items) => [...items]

function playersFor(count: number): LocalPlayer[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${String(index)}`,
    nickname: `p${String(index)}`,
    teamId: '',
    isHost: index === 0,
  }))
}

function teamsFor(count: number): TeamWire[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `t${String(index)}`,
    name: `Team ${String(index + 1)}`,
  }))
}

/** Per Team in roster order, the indices of the Players sitting on it. */
function membershipByTeam(
  players: LocalPlayer[],
  teams: TeamWire[],
): number[][] {
  return teams.map((team) =>
    players.reduce<number[]>((indices, player, index) => {
      if (player.teamId === team.id) {
        indices.push(index)
      }
      return indices
    }, []),
  )
}

describe('dealAssignments', () => {
  it.each(fixture.cases)('matches the shared fixture: $name', (dealCase) => {
    const teams = teamsFor(dealCase.teamCount)
    const { players } = dealAssignments(
      playersFor(dealCase.playerCount),
      teams,
      identity,
    )
    expect(membershipByTeam(players, teams)).toEqual(dealCase.teams)
  })

  it('reports only the Players who actually moved', () => {
    const teams = teamsFor(2)
    const first = dealAssignments(playersFor(4), teams, identity)
    expect(first.changed).toHaveLength(4)
    for (const moved of first.changed) {
      const player = first.players.find((p) => p.id === moved.playerId)
      expect(player?.teamId).toBe(moved.teamId)
    }

    // An identical re-deal reproduces the same seating, so it must be silent — no redundant
    // playerTeamChanged reaches the fold.
    const again = dealAssignments(first.players, teams, identity)
    expect(again.changed).toEqual([])
  })

  it('keeps the roster in join order so the lobby does not reshuffle visually', () => {
    const reverse: ShuffleFn = (items) => [...items].reverse()
    const { players } = dealAssignments(playersFor(4), teamsFor(2), reverse)
    expect(players.map((player) => player.id)).toEqual(['p0', 'p1', 'p2', 'p3'])
  })

  it('tolerates a Game with no Teams rather than dividing by zero', () => {
    const players = playersFor(3)
    const result = dealAssignments(players, [], identity)
    expect(result.changed).toEqual([])
    expect(result.players).toBe(players)
  })
})
