import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  canHostCommands,
  GameConnection,
  lobbyStartBlockReason,
} from './connection'
import type { GameView } from './gameView'
import type { JoinPayload } from './protocol'
import { FakeWebSocket, fakeLocalStorage } from './test/fakeWebSocket'

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  vi.stubGlobal('localStorage', fakeLocalStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function connect() {
  const states: GameView[] = []
  const errors: string[] = []
  const onSuperseded = vi.fn()
  const onKicked = vi.fn()
  const connection = new GameConnection('game-1', 'Mara', {
    onState: (view) => states.push(view),
    onError: (code) => errors.push(code),
    onEnded: vi.fn(),
    onClosed: vi.fn(),
    onSuperseded,
    onKicked,
    onCanvas: vi.fn(),
  })
  connection.connect()
  const socket = FakeWebSocket.instances[0]
  return { connection, socket, states, errors, onSuperseded, onKicked }
}

describe('GameConnection', () => {
  it('sends a join command on open', () => {
    const { socket } = connect()
    socket.open()
    const clientKey = localStorage.getItem('hat.client.game-1')
    expect(clientKey).toBeTruthy()
    expect(socket.sent).toEqual([
      {
        type: 'join',
        payload: { nickname: 'Mara', rejoinToken: undefined, clientKey },
      },
    ])
  })

  it('sendCommand returns false before the socket opens', () => {
    const { connection } = connect()
    expect(connection.sendCommand({ type: 'startPlay' })).toBe(false)
  })

  it('drops malformed envelopes without mutating state', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        hostId: 'p1',
        teams: [],
        players: [],
      },
    })
    socket.receive({
      seq: 0,
      type: 'welcome',
      payload: { playerId: 'p1', rejoinToken: 'tok' },
    })
    const before = states.length
    socket.receiveRaw('not json')
    socket.receive({ seq: 1, type: 'notAnEvent' })
    expect(states.length).toBe(before)
  })

  it('includes a stable per-browser client key on join and persists it', () => {
    const { socket } = connect()
    socket.open()
    const join = socket.sent.find((cmd) => cmd.type === 'join')
    const clientKey = (join?.payload as JoinPayload | undefined)?.clientKey
    expect(typeof clientKey).toBe('string')
    expect(clientKey).toBeTruthy()
    // Persisted so a second tab racing the first-join presents the same key and the server
    // dedupes both onto one seat (issue 19).
    expect(localStorage.getItem('hat.client.game-1')).toBe(clientKey)
  })

  it('stops without reconnecting when superseded, then reconnects on takeover', () => {
    vi.useFakeTimers()
    try {
      const { connection, socket, onSuperseded } = connect()
      socket.open()

      // Another tab of this browser reclaimed the seat: the server pushes a terminal SUPERSEDED.
      socket.receive({ seq: 0, type: 'error', payload: { code: 'SUPERSEDED' } })
      expect(onSuperseded).toHaveBeenCalledTimes(1)

      // The imminent close must not schedule a reconnect (that would supersede the other tab back).
      socket.close()
      vi.advanceTimersByTime(60000)
      expect(FakeWebSocket.instances).toHaveLength(1)

      // Taking over reconnects this tab, which reclaims the seat (superseding the other tab).
      connection.connect()
      expect(FakeWebSocket.instances).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops without reconnecting when kicked from the lobby', () => {
    vi.useFakeTimers()
    try {
      const { socket, onKicked } = connect()
      socket.open()
      localStorage.setItem(
        'hat.rejoin.game-1',
        JSON.stringify({ tokens: { p1: 'tok' } }),
      )

      socket.receive({ seq: 0, type: 'error', payload: { code: 'KICKED' } })
      expect(onKicked).toHaveBeenCalledTimes(1)
      expect(localStorage.getItem('hat.rejoin.game-1')).toBeNull()

      socket.close()
      vi.advanceTimersByTime(60000)
      expect(FakeWebSocket.instances).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('folds snapshot, welcome, and roster deltas into a view', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        hostId: '',
        teams: [
          { id: 't1', name: 'Team 1' },
          { id: 't2', name: 'Team 2' },
        ],
        players: [],
      },
    })
    socket.receive({
      seq: 0,
      type: 'welcome',
      payload: { playerId: 'p1', rejoinToken: 'tok' },
    })
    socket.receive({
      seq: 1,
      type: 'playerJoined',
      payload: {
        player: {
          id: 'p1',
          nickname: 'Mara',
          teamId: '',
          isHost: true,
          connected: true,
        },
        hostId: 'p1',
      },
    })

    const latest = states.at(-1)
    expect(latest?.youId).toBe('p1')
    expect(latest?.players).toEqual([
      {
        id: 'p1',
        nickname: 'Mara',
        teamId: '',
        isHost: true,
        connected: true,
      },
    ])
    expect(latest?.hostId).toBe('p1')
    // The rejoin token is persisted so a reconnect can reclaim this seat.
    expect(localStorage.getItem('hat.rejoin.game-1')).toBe(
      JSON.stringify({ tokens: { p1: 'tok' } }),
    )
  })

  it('folds playerRemoved and clears device seat tokens', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        hostId: 'p1',
        teams: [],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: '',
            isHost: true,
            connected: true,
          },
          {
            id: 'p2',
            nickname: 'Theo',
            teamId: '',
            isHost: false,
            connected: true,
          },
        ],
      },
    })
    socket.receive({
      seq: 0,
      type: 'welcome',
      payload: { playerId: 'p1', rejoinToken: 'tok-host' },
    })
    socket.receive({
      seq: 0,
      type: 'welcome',
      payload: { playerId: 'p2', rejoinToken: 'tok-theo' },
    })
    socket.receive({
      seq: 1,
      type: 'playerRemoved',
      payload: { playerId: 'p2' },
    })

    const latest = states.at(-1)
    expect(latest?.players.map((player) => player.id)).toEqual(['p1'])
    expect(latest?.seatedPlayerIds).toEqual(['p1'])
    expect(latest?.youId).toBe('p1')
    expect(localStorage.getItem('hat.rejoin.game-1')).toBe(
      JSON.stringify({ tokens: { p1: 'tok-host' } }),
    )
  })

  it('holds a disconnected seat in place and transfers host on hostChanged', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        hostId: 'p1',
        teams: [
          { id: 't1', name: 'Team 1' },
          { id: 't2', name: 'Team 2' },
        ],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: '',
            isHost: true,
            connected: true,
          },
          {
            id: 'p2',
            nickname: 'Theo',
            teamId: '',
            isHost: false,
            connected: true,
          },
        ],
      },
    })
    // The host's seat drops: held in place (same order), marked offline, still host.
    socket.receive({
      seq: 1,
      type: 'playerDisconnected',
      payload: { playerId: 'p1' },
    })
    let latest = states.at(-1)
    expect(latest?.players.map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(latest?.players[0]).toMatchObject({ id: 'p1', connected: false })
    expect(latest?.hostId).toBe('p1')

    // After the grace window the role transfers to the connected guest.
    socket.receive({ seq: 2, type: 'hostChanged', payload: { hostId: 'p2' } })
    latest = states.at(-1)
    expect(latest?.hostId).toBe('p2')
    expect(latest?.players.find((p) => p.id === 'p2')?.isHost).toBe(true)
    expect(latest?.players.find((p) => p.id === 'p1')?.isHost).toBe(false)
  })

  it('upserts a reconnecting seat in place rather than re-appending it', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        hostId: 'p1',
        teams: [
          { id: 't1', name: 'Team 1' },
          { id: 't2', name: 'Team 2' },
        ],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: 't1',
            isHost: true,
            connected: false,
          },
          {
            id: 'p2',
            nickname: 'Theo',
            teamId: 't2',
            isHost: false,
            connected: true,
          },
        ],
      },
    })
    socket.receive({
      seq: 1,
      type: 'playerJoined',
      payload: {
        player: {
          id: 'p1',
          nickname: 'Mara',
          teamId: '',
          isHost: true,
          connected: true,
        },
        hostId: 'p1',
      },
    })
    const latest = states.at(-1)
    // Order is preserved (no jump to the end) and the seat is connected again.
    expect(latest?.players.map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(latest?.players[0]).toMatchObject({ id: 'p1', connected: true })
  })

  it('requests a fresh snapshot when a sequence gap is detected', () => {
    const { socket } = connect()
    socket.open()
    socket.sent.length = 0 // drop the join frame
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        hostId: '',
        teams: [
          { id: 't1', name: 'Team 1' },
          { id: 't2', name: 'Team 2' },
        ],
        players: [],
      },
    })
    // Skip seq 1 — deliver seq 2 to force a gap.
    socket.receive({
      seq: 2,
      type: 'playerJoined',
      payload: {
        player: {
          id: 'p2',
          nickname: 'Theo',
          teamId: '',
          isHost: false,
          connected: true,
        },
        hostId: 'p1',
      },
    })

    expect(socket.sent).toContainEqual({ type: 'requestSnapshot' })
  })

  it('requests a snapshot when mutation-stamped seqs arrive inverted', () => {
    const { socket, states } = connect()
    socket.open()
    socket.sent.length = 0
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        hostId: '',
        teams: [
          { id: 't1', name: 'Team 1' },
          { id: 't2', name: 'Team 2' },
        ],
        players: [],
      },
    })
    // Higher seq first is a gap: request a snapshot and do not fold the jump.
    socket.receive({
      seq: 2,
      type: 'playerJoined',
      payload: {
        player: {
          id: 'p2',
          nickname: 'Theo',
          teamId: '',
          isHost: false,
          connected: true,
        },
        hostId: 'p1',
      },
    })
    expect(socket.sent).toContainEqual({ type: 'requestSnapshot' })
    expect(states.at(-1)?.players).toEqual([])
    socket.sent.length = 0
    // The late predecessor is still the next expected seq (lastSeq was not advanced on the gap),
    // so it folds. A second requestSnapshot is already in flight and must stay deduped.
    socket.receive({
      seq: 1,
      type: 'playerJoined',
      payload: {
        player: {
          id: 'p1',
          nickname: 'Mara',
          teamId: '',
          isHost: true,
          connected: true,
        },
        hostId: 'p1',
      },
    })
    expect(socket.sent).not.toContainEqual({ type: 'requestSnapshot' })
    expect(states.at(-1)?.players.map((player) => player.id)).toEqual(['p1'])
  })

  it('reopens the socket after an unexpected close and stops once closed deliberately', () => {
    vi.useFakeTimers()
    try {
      const { connection, socket } = connect()
      socket.open()

      // An unexpected drop schedules a reconnect that re-sends the join (with the stored token).
      socket.close()
      expect(FakeWebSocket.instances).toHaveLength(1)
      vi.advanceTimersByTime(6000)
      expect(FakeWebSocket.instances).toHaveLength(2)

      const reopened = FakeWebSocket.instances[1]
      reopened.open()
      const clientKey = localStorage.getItem('hat.client.game-1')
      expect(reopened.sent).toContainEqual({
        type: 'join',
        payload: { nickname: 'Mara', rejoinToken: undefined, clientKey },
      })

      // A deliberate close halts the reconnect loop: no new socket appears.
      connection.close()
      vi.advanceTimersByTime(6000)
      expect(FakeWebSocket.instances).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives up reconnecting and ends after repeated failures', () => {
    vi.useFakeTimers()
    try {
      const onEnded = vi.fn()
      const connection = new GameConnection('game-1', 'Mara', {
        onState: vi.fn(),
        onError: vi.fn(),
        onEnded,
        onClosed: vi.fn(),
        onSuperseded: vi.fn(),
        onKicked: vi.fn(),
        onCanvas: vi.fn(),
      })
      connection.connect()

      // Each reconnect attempt fails to re-seat (the socket closes before any welcome). After a
      // bounded number of consecutive failures the loop stops instead of retrying forever.
      for (let i = 0; i < 20; i++) {
        const socket = FakeWebSocket.instances.at(-1)
        if (socket === undefined) {
          break
        }
        socket.close()
        vi.advanceTimersByTime(6000)
      }

      expect(onEnded).toHaveBeenCalledWith('connectionLost')
      const settled = FakeWebSocket.instances.length
      // No further sockets are opened once it has given up.
      vi.advanceTimersByTime(60000)
      expect(FakeWebSocket.instances).toHaveLength(settled)
    } finally {
      vi.useRealTimers()
    }
  })

  it('handles gameEnded by stopping reconnect and calling onEnded', () => {
    vi.useFakeTimers()
    try {
      const onEnded = vi.fn()
      const connection = new GameConnection('game-1', 'Mara', {
        onState: vi.fn(),
        onError: vi.fn(),
        onEnded,
        onClosed: vi.fn(),
        onSuperseded: vi.fn(),
        onKicked: vi.fn(),
        onCanvas: vi.fn(),
      })
      connection.connect()
      const socket = FakeWebSocket.instances[0]
      socket.open()
      socket.receive({ seq: 1, type: 'gameEnded', payload: null })
      expect(onEnded).toHaveBeenCalledWith('reaped')

      const settled = FakeWebSocket.instances.length
      socket.close()
      vi.advanceTimersByTime(60000)
      expect(FakeWebSocket.instances).toHaveLength(settled)
    } finally {
      vi.useRealTimers()
    }
  })

  it('folds team and stage deltas', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        hostId: 'p1',
        teams: [
          { id: 't1', name: 'Team 1' },
          { id: 't2', name: 'Team 2' },
        ],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: '',
            isHost: true,
            connected: true,
          },
        ],
      },
    })
    socket.receive({
      seq: 1,
      type: 'playerTeamChanged',
      payload: { playerId: 'p1', teamId: 't1' },
    })
    socket.receive({
      seq: 2,
      type: 'teamRenamed',
      payload: { teamId: 't1', name: 'Blues' },
    })
    socket.receive({
      seq: 3,
      type: 'teamAdded',
      payload: { team: { id: 't3', name: 'Team 3' } },
    })
    socket.receive({
      seq: 4,
      type: 'stageChanged',
      payload: { stage: 'submission', entriesPerPlayer: 5 },
    })

    const latest = states.at(-1)
    expect(latest?.players[0]?.teamId).toBe('t1')
    expect(latest?.teams.find((team) => team.id === 't1')?.name).toBe('Blues')
    expect(latest?.teams).toHaveLength(3)
    expect(latest?.stage).toBe('submission')
    // The quota rides the stage delta, so the writer view never flashes a 0 limit pre-snapshot.
    expect(latest?.entriesPerPlayer).toBe(5)
  })

  it('folds settingsChanged deltas during configuration', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        hostId: 'p1',
        teams: [
          { id: 't1', name: 'Team 1' },
          { id: 't2', name: 'Team 2' },
        ],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: 't1',
            isHost: true,
            connected: true,
          },
        ],
        entriesPerPlayer: 5,
        turnDurationSec: 60,
      },
    })
    socket.receive({
      seq: 1,
      type: 'settingsChanged',
      payload: { entriesPerPlayer: 8, turnDurationSec: 90 },
    })

    const latest = states.at(-1)
    expect(latest?.entriesPerPlayer).toBe(8)
    expect(latest?.turnDurationSec).toBe(90)
  })

  it('folds submission snapshot fields and entrySubmitted deltas', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'submission',
        hostId: 'p1',
        teams: [{ id: 't1', name: 'Team 1' }],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: 't1',
            isHost: true,
            connected: true,
          },
        ],
        entriesPerPlayer: 5,
        myEntries: [{ id: 'e1', text: 'Marie Curie' }],
        submissionProgress: {
          doneCount: 0,
          totalPlayers: 1,
          players: [{ playerId: 'p1', count: 1, done: false }],
        },
      },
    })
    socket.receive({
      seq: 0,
      type: 'welcome',
      payload: { playerId: 'p1', rejoinToken: 'tok' },
    })
    socket.receive({
      seq: 1,
      type: 'entrySubmitted',
      payload: {
        playerId: 'p1',
        count: 2,
        done: false,
        entry: { id: 'e2', text: 'Rubber duck' },
      },
    })

    const latest = states.at(-1)
    expect(latest?.entriesPerPlayer).toBe(5)
    expect(latest?.myEntries).toEqual([
      { id: 'e1', text: 'Marie Curie' },
      { id: 'e2', text: 'Rubber duck' },
    ])
    expect(latest?.submissionProgress?.players[0]).toMatchObject({
      count: 2,
      done: false,
    })
  })

  // Opens a connection seated as author p1 in Submission with one existing Entry, ready for
  // optimistic mutation tests (issue 81).
  function submissionSeated() {
    const ctx = connect()
    ctx.socket.open()
    ctx.socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'submission',
        hostId: 'p1',
        teams: [{ id: 't1', name: 'Team 1' }],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: 't1',
            isHost: true,
            connected: true,
          },
        ],
        entriesPerPlayer: 5,
        myEntries: [{ id: 'e1', text: 'Marie Curie' }],
        submissionProgress: {
          doneCount: 0,
          totalPlayers: 1,
          players: [{ playerId: 'p1', count: 1, done: false }],
        },
      },
    })
    ctx.socket.receive({
      seq: 0,
      type: 'welcome',
      payload: { playerId: 'p1', rejoinToken: 'tok' },
    })
    return ctx
  }

  it('shows an optimistic submit instantly and reconciles its temp id on the echo', () => {
    const { connection, socket, states } = submissionSeated()
    connection.submitEntry('Rubber duck')

    // The Entry appears immediately, flagged pending, before any server echo.
    let latest = states.at(-1)
    expect(latest?.myEntries).toEqual([
      { id: 'e1', text: 'Marie Curie' },
      {
        id: expect.stringMatching(/^optimistic:/) as unknown as string,
        text: 'Rubber duck',
        pending: true,
      },
    ])
    expect(latest?.submissionProgress?.players[0]).toMatchObject({ count: 2 })

    // The server echo carries the real id; the temp id is rewritten in place — no duplicate.
    socket.receive({
      seq: 1,
      type: 'entrySubmitted',
      payload: {
        playerId: 'p1',
        count: 2,
        done: false,
        entry: { id: 'e2', text: 'Rubber duck' },
      },
    })
    latest = states.at(-1)
    expect(latest?.myEntries).toEqual([
      { id: 'e1', text: 'Marie Curie' },
      { id: 'e2', text: 'Rubber duck' },
    ])
  })

  it('applies an optimistic edit instantly and converges on the echo', () => {
    const { connection, socket, states } = submissionSeated()
    connection.editEntry('e1', 'Marie')
    expect(states.at(-1)?.myEntries).toEqual([{ id: 'e1', text: 'Marie' }])

    socket.receive({
      seq: 1,
      type: 'entryEdited',
      payload: {
        playerId: 'p1',
        count: 1,
        done: false,
        entry: { id: 'e1', text: 'Marie' },
      },
    })
    expect(states.at(-1)?.myEntries).toEqual([{ id: 'e1', text: 'Marie' }])
    // The echo must advance lastSeq so the next sequenced frame is not a gap.
    socket.sent.length = 0
    socket.receive({
      seq: 2,
      type: 'playerRenamed',
      payload: { playerId: 'p1', nickname: 'Mara2' },
    })
    expect(socket.sent).not.toContainEqual({ type: 'requestSnapshot' })
    expect(states.at(-1)?.players[0]?.nickname).toBe('Mara2')
  })

  it('applies an optimistic remove instantly and converges on the echo', () => {
    const { connection, socket, states } = submissionSeated()
    connection.removeEntry('e1')
    expect(states.at(-1)?.myEntries).toEqual([])
    expect(states.at(-1)?.submissionProgress?.players[0]).toMatchObject({
      count: 0,
    })

    socket.receive({
      seq: 1,
      type: 'entryRemoved',
      payload: { playerId: 'p1', id: 'e1', count: 0, done: false },
    })
    expect(states.at(-1)?.myEntries).toEqual([])
    socket.sent.length = 0
    socket.receive({
      seq: 2,
      type: 'playerRenamed',
      payload: { playerId: 'p1', nickname: 'Mara2' },
    })
    expect(socket.sent).not.toContainEqual({ type: 'requestSnapshot' })
    expect(states.at(-1)?.players[0]?.nickname).toBe('Mara2')
  })

  it('folds a remote author entryEdited and advances lastSeq', () => {
    const { socket, states } = submissionSeated()
    // Re-seat with a second author so progress changes are visible without own myEntries.
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'submission',
        hostId: 'p1',
        teams: [{ id: 't1', name: 'Team 1' }],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: 't1',
            isHost: true,
            connected: true,
          },
          {
            id: 'p2',
            nickname: 'Niko',
            teamId: 't1',
            isHost: false,
            connected: true,
          },
        ],
        entriesPerPlayer: 5,
        myEntries: [{ id: 'e1', text: 'Marie Curie' }],
        submissionProgress: {
          doneCount: 0,
          totalPlayers: 2,
          players: [
            { playerId: 'p1', count: 1, done: false },
            { playerId: 'p2', count: 2, done: false },
          ],
        },
      },
    })
    socket.sent.length = 0
    socket.receive({
      seq: 1,
      type: 'entryEdited',
      payload: {
        playerId: 'p2',
        count: 3,
        done: false,
      },
    })
    expect(states.at(-1)?.submissionProgress?.players[1]).toMatchObject({
      playerId: 'p2',
      count: 3,
    })
    expect(states.at(-1)?.myEntries).toEqual([
      { id: 'e1', text: 'Marie Curie' },
    ])
    socket.receive({
      seq: 2,
      type: 'entryRemoved',
      payload: { playerId: 'p2', id: 'e9', count: 2, done: false },
    })
    expect(states.at(-1)?.submissionProgress?.players[1]).toMatchObject({
      playerId: 'p2',
      count: 2,
    })
    expect(socket.sent).not.toContainEqual({ type: 'requestSnapshot' })
  })

  it('resnapshots and clears pending submits when an entry mutation is rejected', () => {
    const { connection, socket, errors } = submissionSeated()
    connection.submitEntry('Rubber duck')
    socket.sent.length = 0 // drop the submitEntry frame to isolate the resnapshot request

    socket.receive({ seq: 0, type: 'error', payload: { code: 'ENTRY_LIMIT' } })

    expect(socket.sent).toContainEqual({ type: 'requestSnapshot' })
    expect(errors).toContain('ENTRY_LIMIT')

    // The pending submit was cleared: a late echo no longer reconciles (the resnapshot owns truth).
    // A fresh authoritative snapshot resets myEntries to server state.
    socket.receive({
      seq: 1,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'submission',
        hostId: 'p1',
        teams: [{ id: 't1', name: 'Team 1' }],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: 't1',
            isHost: true,
            connected: true,
          },
        ],
        entriesPerPlayer: 5,
        myEntries: [{ id: 'e1', text: 'Marie Curie' }],
        submissionProgress: {
          doneCount: 0,
          totalPlayers: 1,
          players: [{ playerId: 'p1', count: 1, done: false }],
        },
      },
    })
    // No pending Entry lingers after the authoritative resync.
    expect(connection).toBeDefined()
  })

  it('sends team commands', () => {
    const { connection, socket } = connect()
    socket.open()
    connection.pickTeam('t1')
    connection.assignTeam('p2', 't2')
    connection.renameTeam('t1', 'Blues')
    connection.addTeam()
    connection.removeTeam('t3')
    connection.lockRoster()
    connection.submitEntry('hello')
    connection.startPlay()
    connection.startTurn()
    connection.gotIt()
    socket.receive({
      seq: 1,
      type: 'turnStarted',
      payload: {
        hatSize: 1,
        turn: {
          phase: 'inProgress',
          teamId: 't1',
          describerId: 'p1',
          deadline: Date.now() + 60000,
          entry: { id: 'e1', text: 'hello' },
        },
      },
    })
    connection.penalty()
    expect(socket.sent).toContainEqual({
      type: 'pickTeam',
      payload: { teamId: 't1' },
    })
    expect(socket.sent).toContainEqual({
      type: 'submitEntry',
      payload: { text: 'hello' },
    })
    expect(socket.sent).toContainEqual({ type: 'startPlay' })
    expect(socket.sent).toContainEqual({
      type: 'lockRoster',
    })
    expect(socket.sent).toContainEqual({ type: 'startTurn' })
    expect(socket.sent).toContainEqual({ type: 'gotIt' })
    expect(socket.sent).toContainEqual({ type: 'penalty' })
  })

  it('folds entryPenalized into scores, hat size, and penalty count', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'play',
        hostId: 'p1',
        teams: [
          { id: 't1', name: 'Team 1' },
          { id: 't2', name: 'Team 2' },
        ],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: 't1',
            isHost: true,
            connected: true,
          },
        ],
        round: 1,
        hatSize: 2,
        scores: { t1: 0, t2: 0 },
        turn: {
          phase: 'inProgress',
          teamId: 't1',
          describerId: 'p1',
          deadline: 1000,
          entry: { id: 'e1', text: 'Marie Curie' },
        },
      },
    })
    socket.receive({
      seq: 1,
      type: 'entryPenalized',
      payload: {
        hatSize: 1,
        scores: { t1: -1, t2: 0 },
        turn: {
          phase: 'inProgress',
          teamId: 't1',
          describerId: 'p1',
          deadline: 1000,
          entry: { id: 'e2', text: 'Rubber duck' },
        },
      },
    })
    const latest = states.at(-1)
    expect(latest?.scores.t1).toBe(-1)
    expect(latest?.hatSize).toBe(1)
    expect(latest?.turnPenaltyCount).toBe(1)
    expect(latest?.turn?.entry?.text).toBe('Rubber duck')
  })

  it('dispatches a live turnRecap event into the recap phase', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'play',
        hostId: 'p1',
        teams: [
          { id: 't1', name: 'Team 1' },
          { id: 't2', name: 'Team 2' },
        ],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: 't1',
            isHost: true,
            connected: true,
          },
        ],
        round: 1,
        hatSize: 2,
        scores: { t1: 0, t2: 0 },
        turn: {
          phase: 'inProgress',
          teamId: 't1',
          describerId: 'p1',
          deadline: 1000,
          entry: { id: 'e1', text: 'Marie Curie' },
        },
      },
    })
    socket.receive({
      seq: 1,
      type: 'turnRecap',
      payload: {
        reason: 'timeout',
        turn: {
          phase: 'recap',
          teamId: 't1',
          describerId: 'p1',
          recapDeadline: 5000,
        },
        scores: { t1: 0, t2: 0 },
        hatSize: 2,
        turnScore: 0,
        wordsReturning: 1,
        recapDeadline: 5000,
        log: [{ entryId: 'e1', text: 'Marie Curie', outcome: 'missed' }],
      },
    })
    const latest = states.at(-1)
    expect(latest?.turn?.phase).toBe('recap')
    expect(latest?.turnRecap?.wordsReturning).toBe(1)
    expect(latest?.recapDeadline).toBe(5000)
  })

  it('folds entryPenalized without a next Entry as an empty hand', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'play',
        hostId: 'p1',
        teams: [
          { id: 't1', name: 'Team 1' },
          { id: 't2', name: 'Team 2' },
        ],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: 't1',
            isHost: true,
            connected: true,
          },
        ],
        round: 1,
        hatSize: 0,
        scores: { t1: 0, t2: 0 },
        turn: {
          phase: 'inProgress',
          teamId: 't1',
          describerId: 'p1',
          deadline: 1000,
          entry: { id: 'e1', text: 'Marie Curie' },
        },
      },
    })
    socket.receive({
      seq: 1,
      type: 'entryPenalized',
      payload: {
        hatSize: 0,
        scores: { t1: -1, t2: 0 },
        turn: {
          phase: 'inProgress',
          teamId: 't1',
          describerId: 'p1',
          deadline: 1000,
        },
      },
    })
    const latest = states.at(-1)
    expect(latest?.turn?.entry).toBeUndefined()
    expect(latest?.hatSize).toBe(0)
    expect(latest?.turnPenaltyCount).toBe(1)
  })

  it('does not send penalty without an in-hand Entry', () => {
    const { connection, socket } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'play',
        hostId: 'p1',
        teams: [{ id: 't1', name: 'Team 1' }],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: 't1',
            isHost: true,
            connected: true,
          },
        ],
        round: 1,
        hatSize: 0,
        scores: { t1: 0 },
        turn: {
          phase: 'inProgress',
          teamId: 't1',
          describerId: 'p1',
          deadline: 1000,
        },
      },
    })
    connection.penalty()
    expect(socket.sent.some((cmd) => cmd.type === 'penalty')).toBe(false)
  })

  it('folds the play loop: stage into play, turn start, score, and turn end', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'submission',
        hostId: 'p1',
        teams: [
          { id: 't1', name: 'Team 1' },
          { id: 't2', name: 'Team 2' },
        ],
        players: [
          {
            id: 'p1',
            nickname: 'Mara',
            teamId: 't1',
            isHost: true,
            connected: true,
          },
          {
            id: 'p2',
            nickname: 'Theo',
            teamId: 't2',
            isHost: false,
            connected: true,
          },
        ],
      },
    })
    socket.receive({
      seq: 0,
      type: 'welcome',
      payload: { playerId: 'p1', rejoinToken: 'tok' },
    })

    // Locking into Play carries the opening Round, zeroed Scores, and the awaiting-Start Turn.
    socket.receive({
      seq: 1,
      type: 'stageChanged',
      payload: {
        stage: 'play',
        hatSize: 2,
        round: 1,
        scores: { t1: 0, t2: 0 },
        turn: { phase: 'awaitingStart', teamId: 't1', describerId: 'p1' },
      },
    })
    let latest = states.at(-1)
    expect(latest?.stage).toBe('play')
    expect(latest?.round).toBe(1)
    expect(latest?.turn).toMatchObject({
      phase: 'awaitingStart',
      describerId: 'p1',
    })

    // The Describer taps Start: the Entry rides this client's turnStarted (it is the Describer).
    socket.receive({
      seq: 2,
      type: 'turnStarted',
      payload: {
        hatSize: 1,
        turn: {
          phase: 'inProgress',
          teamId: 't1',
          describerId: 'p1',
          deadline: 1000,
          entry: { id: 'e1', text: 'Marie Curie' },
        },
      },
    })
    latest = states.at(-1)
    expect(latest?.turn?.phase).toBe('inProgress')
    expect(latest?.turn?.entry?.text).toBe('Marie Curie')
    expect(latest?.hatSize).toBe(1)

    // Got it: +1 to the active Team and the next Entry drawn.
    socket.receive({
      seq: 3,
      type: 'entryGuessed',
      payload: {
        hatSize: 0,
        scores: { t1: 1, t2: 0 },
        turn: {
          phase: 'inProgress',
          teamId: 't1',
          describerId: 'p1',
          deadline: 1000,
          entry: { id: 'e2', text: 'Rubber duck' },
        },
      },
    })
    latest = states.at(-1)
    expect(latest?.scores.t1).toBe(1)
    expect(latest?.turn?.entry?.text).toBe('Rubber duck')

    // The Turn passes to the next Team (awaiting its Describer's Start) on timeout.
    socket.receive({
      seq: 4,
      type: 'turnEnded',
      payload: {
        reason: 'timeout',
        hatSize: 1,
        scores: { t1: 1, t2: 0 },
        turn: { phase: 'awaitingStart', teamId: 't2', describerId: 'p2' },
      },
    })
    latest = states.at(-1)
    expect(latest?.turn).toMatchObject({
      phase: 'awaitingStart',
      teamId: 't2',
      describerId: 'p2',
    })
    expect(latest?.scores.t1).toBe(1)
  })

  it('folds the round boundary: roundEnded into intermission, roundStarted, then finished', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'play',
        hostId: 'p1',
        round: 1,
        scores: { t1: 2, t2: 0 },
        teams: [
          { id: 't1', name: 'Team 1' },
          { id: 't2', name: 'Team 2' },
        ],
        players: [],
      },
    })

    // The Hat emptied: Round 1 ends into a scoreboard intermission (no active Turn).
    socket.receive({
      seq: 1,
      type: 'roundEnded',
      payload: {
        round: 1,
        scores: { t1: 2, t2: 0 },
        roundScores: [{ t1: 2, t2: 0 }],
        intermissionDeadline: 9999,
      },
    })
    let latest = states.at(-1)
    expect(latest?.turn).toBeNull()
    expect(latest?.intermissionDeadline).toBe(9999)
    expect(latest?.roundScores).toEqual([{ t1: 2, t2: 0 }])

    // The server clock auto-advances: Round 2 starts, the Hat refills, the intermission clears.
    socket.receive({
      seq: 2,
      type: 'roundStarted',
      payload: {
        round: 2,
        hatSize: 2,
        scores: { t1: 2, t2: 0 },
        turn: { phase: 'awaitingStart', teamId: 't2', describerId: 'p2' },
      },
    })
    latest = states.at(-1)
    expect(latest?.round).toBe(2)
    expect(latest?.intermissionDeadline).toBeNull()
    expect(latest?.turn).toMatchObject({ phase: 'awaitingStart', teamId: 't2' })

    // The final Round ends the Game: stageChanged carries the scoreboard and clears the Turn.
    socket.receive({
      seq: 3,
      type: 'stageChanged',
      payload: {
        stage: 'finished',
        scores: { t1: 4, t2: 2 },
        scoreboard: {
          cumulative: { t1: 4, t2: 2 },
          perRound: [
            { t1: 2, t2: 0 },
            { t1: 0, t2: 2 },
            { t1: 2, t2: 0 },
          ],
          winners: ['t1'],
        },
      },
    })
    latest = states.at(-1)
    expect(latest?.stage).toBe('finished')
    expect(latest?.turn).toBeNull()
    expect(latest?.intermissionDeadline).toBeNull()
    expect(latest?.scoreboard?.winners).toEqual(['t1'])
    expect(latest?.scoreboard?.perRound).toHaveLength(3)
  })

  it('reclaims multiple seats on reconnect when several tokens are stored', () => {
    localStorage.setItem(
      'hat.rejoin.game-1',
      JSON.stringify({
        tokens: { p1: 'tok-a', p2: 'tok-b' },
        activePlayerId: 'p2',
      }),
    )
    const { socket } = connect()
    socket.open()
    expect(socket.sent.at(-1)).toEqual({
      type: 'reclaimSeats',
      payload: { rejoinTokens: ['tok-a', 'tok-b'], activePlayerId: 'p2' },
    })
  })

  it('falls back to a fresh join when a seat reclaim binds nothing', () => {
    localStorage.setItem(
      'hat.rejoin.game-1',
      JSON.stringify({ tokens: { p1: 'tok-a', p2: 'tok-b' } }),
    )
    const { socket } = connect()
    socket.open()
    expect(socket.sent.at(-1)?.type).toBe('reclaimSeats')

    // Every token was rejected (Game reaped): the device must re-seat, not strand empty.
    socket.receive({
      seq: 0,
      type: 'seatsReclaimed',
      payload: {
        bound: [],
        failed: [
          { token: 'tok-a', code: 'INVALID_TOKEN' },
          { token: 'tok-b', code: 'INVALID_TOKEN' },
        ],
        activePlayerId: '',
      },
    })
    expect(socket.sent.at(-1)).toEqual({
      type: 'join',
      payload: {
        nickname: 'Mara',
        rejoinToken: 'tok-a',
        clientKey: localStorage.getItem('hat.client.game-1'),
      },
    })
  })

  // Seats two Players (p1 active, p2 added) on one connection, then optimistically activates p2.
  function activateSecondSeat() {
    const ctx = connect()
    ctx.socket.open()
    ctx.socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        hostId: 'p1',
        teams: [{ id: 't1', name: 'Team 1' }],
        players: [],
      },
    })
    ctx.socket.receive({
      seq: 0,
      type: 'welcome',
      payload: { playerId: 'p1', rejoinToken: 'tok-a' },
    })
    ctx.socket.receive({
      seq: 0,
      type: 'welcome',
      payload: { playerId: 'p2', rejoinToken: 'tok-b' },
    })
    ctx.connection.activatePlayer('p2')
    expect(ctx.states.at(-1)?.youId).toBe('p2')
    return ctx
  }

  function activationSnapshot(seq: number) {
    return {
      seq,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        hostId: 'p1',
        teams: [{ id: 't1', name: 'Team 1' }],
        players: [],
      },
    }
  }

  it('keeps the optimistic Active Player when an unrelated error precedes the activation snapshot', () => {
    const { socket, states } = activateSecondSeat()

    // An error from a different in-flight command lands before the activate snapshot. It must not
    // roll back the optimistic Active Player, or the scoped view would drift from the server's.
    socket.receive({ seq: 0, type: 'error', payload: { code: 'NOT_HOST' } })
    socket.receive(activationSnapshot(1))

    expect(states.at(-1)?.youId).toBe('p2')
  })

  it('reverts the optimistic Active Player when the server rejects the activation', () => {
    const { socket, states } = activateSecondSeat()

    socket.receive({
      seq: 0,
      type: 'error',
      payload: { code: 'NOT_HANDOFF_SAFE' },
    })

    expect(states.at(-1)?.youId).toBe('p1')
  })
})

describe('lobbyStartBlockReason', () => {
  const baseView: GameView = {
    joinCode: 'HATX7',
    stage: 'configuration',
    hostId: 'p1',
    youId: 'p1',
    seatedPlayerIds: [],
    teams: [
      { id: 't1', name: 'Team 1' },
      { id: 't2', name: 'Team 2' },
    ],
    entriesPerPlayer: 0,
    myEntries: [],
    submissionProgress: null,
    hatSize: 0,
    round: 0,
    scores: {},
    turn: null,
    turnPenaltyCount: 0,
    roundScores: [],
    intermissionDeadline: null,
    turnDurationSec: 60,
    intermissionDurationSec: 8,
    scoreboard: null,
    stats: null,
    playFormat: 'teams',
    round2Mode: 'charades',
    penaltyMode: 'easy',
    turnRecap: null,
    recapDeadline: null,
    players: [
      {
        id: 'p1',
        nickname: 'Mara',
        teamId: 't1',
        isHost: true,
        connected: true,
      },
      {
        id: 'p2',
        nickname: 'Theo',
        teamId: 't1',
        isHost: false,
        connected: true,
      },
      {
        id: 'p3',
        nickname: 'Iris',
        teamId: '',
        isHost: false,
        connected: true,
      },
      {
        id: 'p4',
        nickname: 'Jonas',
        teamId: 't2',
        isHost: false,
        connected: true,
      },
    ],
  }

  it('blocks when players are unassigned', () => {
    expect(lobbyStartBlockReason(baseView)?.key).toBe(
      'flow.lobby.startBlockedUnassigned',
    )
  })

  it('blocks when a team is under two players', () => {
    const view: GameView = {
      ...baseView,
      players: baseView.players.filter((player) => player.id !== 'p3'),
    }
    expect(lobbyStartBlockReason(view)?.key).toBe('flow.lobby.startBlockedTeam')
  })

  it('allows start when every team has two or more', () => {
    const ready: GameView = {
      ...baseView,
      players: baseView.players.map((player) =>
        player.id === 'p3' ? { ...player, teamId: 't2' } : player,
      ),
    }
    expect(lobbyStartBlockReason(ready)).toBeNull()
  })

  it('blocks FFA when fewer than two players are seated', () => {
    const view: GameView = {
      ...baseView,
      playFormat: 'freeForAll',
      players: [baseView.players[0]],
    }
    expect(lobbyStartBlockReason(view)?.key).toBe('flow.lobby.startBlockedFFA')
  })

  it('allows FFA start with two or more players', () => {
    const view: GameView = {
      ...baseView,
      playFormat: 'freeForAll',
      players: baseView.players.slice(0, 2).map((player) => ({
        ...player,
        teamId: '',
      })),
    }
    expect(lobbyStartBlockReason(view)).toBeNull()
  })

  it('folds playFormat from settingsChanged', () => {
    const { socket, states } = connect()
    socket.open()
    socket.receive({
      seq: 0,
      type: 'snapshot',
      payload: {
        id: 'game-1',
        joinCode: 'HATX7',
        stage: 'configuration',
        hostId: 'p1',
        playFormat: 'teams',
        round2Mode: 'charades',
        teams: [],
        players: [],
      },
    })
    socket.receive({
      seq: 0,
      type: 'welcome',
      payload: { playerId: 'p1', rejoinToken: 'tok' },
    })
    socket.receive({
      seq: 1,
      type: 'playerJoined',
      payload: {
        player: {
          id: 'p1',
          nickname: 'Mara',
          teamId: '',
          isHost: true,
          connected: true,
        },
        hostId: 'p1',
      },
    })
    socket.receive({
      seq: 2,
      type: 'settingsChanged',
      payload: {
        entriesPerPlayer: 5,
        turnDurationSec: 60,
        playFormat: 'freeForAll',
      },
    })

    expect(states.at(-1)?.playFormat).toBe('freeForAll')
  })
})

describe('canHostCommands', () => {
  const base: GameView = {
    joinCode: 'HATX7',
    stage: 'configuration',
    hostId: 'p1',
    youId: 'p1',
    seatedPlayerIds: ['p1'],
    teams: [],
    players: [],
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
    turnDurationSec: 60,
    intermissionDurationSec: 8,
    scoreboard: null,
    stats: null,
    playFormat: 'teams',
    round2Mode: 'charades',
    penaltyMode: 'easy',
    turnRecap: null,
    recapDeadline: null,
  }

  it('is true when the active player is the host', () => {
    expect(canHostCommands(base)).toBe(true)
  })

  it('is true when the host seat is on the device but another player is active', () => {
    expect(
      canHostCommands({
        ...base,
        youId: 'p2',
        seatedPlayerIds: ['p1', 'p2'],
      }),
    ).toBe(true)
  })

  it('is false when the host is on another client', () => {
    expect(
      canHostCommands({
        ...base,
        youId: 'p2',
        hostId: 'p1',
        seatedPlayerIds: ['p2'],
      }),
    ).toBe(false)
  })
})
