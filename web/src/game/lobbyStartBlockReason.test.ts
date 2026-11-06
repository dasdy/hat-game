import { describe, expect, it } from 'vitest'
import type { GameView } from './gameView'
import { lobbyStartBlockReason } from './connection'
import type { PlayFormat } from './protocol'
import fixtureRaw from '../../../testdata/lobby_roster_cases.json?raw'

// The shared fixture is read at test time by both this test and the server
// (server.TestRosterLockMatchesFixture). lobbyStartBlockReason is a localized UX affordance, but
// it must accept exactly the rosters the authoritative server rule (canLockRoster) accepts.
interface RosterLockCase {
  name: string
  playFormat: PlayFormat
  teams: string[]
  /** Each Player's Team ID, or '' for an unassigned Player. */
  players: string[]
  canLock: boolean
}

const fixture = JSON.parse(fixtureRaw) as {
  cases: RosterLockCase[]
}

// A configuration-stage GameView holding only the fields lobbyStartBlockReason reads; everything
// else takes a neutral default so the helper stays focused on the roster shape under test.
function viewFromCase(rosterCase: RosterLockCase): GameView {
  return {
    joinCode: '',
    stage: 'configuration',
    teams: rosterCase.teams.map((id) => ({ id, name: id })),
    players: rosterCase.players.map((teamId, index) => ({
      id: `p${String(index)}`,
      nickname: `p${String(index)}`,
      teamId,
      isHost: index === 0,
      connected: true,
    })),
    hostId: 'p0',
    youId: 'p0',
    seatedPlayerIds: [],
    entriesPerPlayer: 5,
    myEntries: [],
    submissionProgress: null,
    hatSize: 0,
    round: 0,
    scores: {},
    turn: null,
    turnPenaltyCount: 0,
    roundScores: [],
    intermissionDeadline: null,
    turnDurationsSec: [60, 60, 60],
    intermissionDurationSec: 8,
    scoreboard: null,
    stats: null,
    playFormat: rosterCase.playFormat,
    round2Mode: 'charades',
    penaltyMode: 'easy',
    turnRecap: null,
    recapDeadline: null,
  }
}

describe('lobbyStartBlockReason agrees with server canLockRoster', () => {
  for (const rosterCase of fixture.cases) {
    it(rosterCase.name, () => {
      const canLock = lobbyStartBlockReason(viewFromCase(rosterCase)) === null
      expect(canLock).toBe(rosterCase.canLock)
    })
  }
})

describe('lobbyStartBlockReason i18n keys', () => {
  it.each([
    [
      'unassigned player',
      {
        playFormat: 'teams' as const,
        teams: ['A', 'B'],
        players: ['A', 'A', 'B', 'B', ''],
      },
      'flow.lobby.startBlockedUnassigned',
    ],
    [
      'team under two players',
      {
        playFormat: 'teams' as const,
        teams: ['A', 'B'],
        players: ['A', 'A', 'B'],
      },
      'flow.lobby.startBlockedTeam',
    ],
    [
      'every team has two or more',
      {
        playFormat: 'teams' as const,
        teams: ['A', 'B'],
        players: ['A', 'A', 'B', 'B'],
      },
      null,
    ],
    [
      'FFA under two seated',
      {
        playFormat: 'freeForAll' as const,
        teams: [] as string[],
        players: [''],
      },
      'flow.lobby.startBlockedFFA',
    ],
    [
      'FFA two or more seated',
      {
        playFormat: 'freeForAll' as const,
        teams: [] as string[],
        players: ['', ''],
      },
      null,
    ],
  ])('%s', (_name, roster, key) => {
    const reason = lobbyStartBlockReason(
      viewFromCase({ name: _name, canLock: key === null, ...roster }),
    )
    expect(reason?.key ?? null).toBe(key)
  })
})
