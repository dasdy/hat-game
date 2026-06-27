import { describe, expect, it } from 'vitest'
import type { GameView } from './connection'
import { lobbyStartBlockReason } from './connection'
import type { PlayFormat } from './protocol'
// The shared fixture (repo-root testdata/) is consumed at test time by both this test and the
// server (server.TestRosterLockMatchesFixture). lobbyStartBlockReason is a localized UX
// affordance, but it must accept exactly the rosters the authoritative server rule
// (canLockRoster) accepts, so a case added here is checked on both sides.
import rosterCases from '../../../testdata/lobby_roster_cases.json'

interface RosterLockCase {
  name: string
  playFormat: PlayFormat
  teams: string[]
  /** Each Player's Team ID, or '' for an unassigned Player. */
  players: string[]
  canLock: boolean
}

// A configuration-stage GameView holding only the fields lobbyStartBlockReason reads; everything
// else takes a neutral default so the helper stays focused on the roster shape under test.
function viewFromCase(c: RosterLockCase): GameView {
  return {
    joinCode: '',
    stage: 'configuration',
    teams: c.teams.map((id) => ({ id, name: id })),
    players: c.players.map((teamId, i) => ({
      id: `p${String(i)}`,
      nickname: `p${String(i)}`,
      teamId,
      isHost: i === 0,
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
    roundScores: [],
    intermissionDeadline: null,
    turnDurationSec: 60,
    intermissionDurationSec: 8,
    scoreboard: null,
    playFormat: c.playFormat,
    round2Mode: 'charades',
  }
}

describe('lobbyStartBlockReason agrees with server canLockRoster', () => {
  for (const raw of rosterCases.cases) {
    const c: RosterLockCase = {
      ...raw,
      playFormat: raw.playFormat as PlayFormat,
    }
    it(c.name, () => {
      const canLock = lobbyStartBlockReason(viewFromCase(c)) === null
      expect(canLock).toBe(c.canLock)
    })
  }
})
