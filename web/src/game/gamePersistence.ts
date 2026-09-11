import {
  readOrCreateClientKey,
  readSeatTokens,
  removeSeatToken,
  clearSeatTokens,
  clearClientKey,
  writeActivePlayerId,
  writeSeatToken,
} from '../storage'
import type {
  Command,
  JoinPayload,
  ReclaimSeatsPayload,
  SeatsReclaimedPayload,
  WelcomePayload,
} from './protocol'

/** Build the join command for a single-seat reconnect or fresh join. */
export function buildJoinCommand(gameId: string, nickname: string): Command {
  const seats = readSeatTokens(gameId)
  const tokens = seats ? Object.values(seats.tokens) : []
  return {
    type: 'join',
    payload: {
      nickname,
      rejoinToken: tokens[0] ?? undefined,
      clientKey: readOrCreateClientKey(gameId),
    } satisfies JoinPayload,
  }
}

/** Build reclaimSeats when multiple stored tokens exist (shared device, issue 10). */
export function buildReclaimCommand(gameId: string): Command | null {
  const seats = readSeatTokens(gameId)
  const tokens = seats ? Object.values(seats.tokens) : []
  if (tokens.length <= 1) {
    return null
  }
  return {
    type: 'reclaimSeats',
    payload: {
      rejoinTokens: tokens,
      activePlayerId: seats?.activePlayerId,
    } satisfies ReclaimSeatsPayload,
  }
}

export function persistWelcome(gameId: string, payload: WelcomePayload): void {
  writeSeatToken(gameId, payload.playerId, payload.rejoinToken)
}

export function persistSeatsReclaimed(
  gameId: string,
  payload: SeatsReclaimedPayload,
): void {
  for (const seat of payload.bound) {
    writeSeatToken(gameId, seat.playerId, seat.rejoinToken)
  }
  const active = payload.activePlayerId || payload.bound[0]?.playerId || null
  if (active) {
    writeActivePlayerId(gameId, active)
  }
}

export function persistActivePlayer(gameId: string, playerId: string): void {
  writeActivePlayerId(gameId, playerId)
}

export function removePlayerSeat(gameId: string, playerId: string): void {
  removeSeatToken(gameId, playerId)
}

export function clearGameSeats(gameId: string): void {
  clearSeatTokens(gameId)
}

/** Leave forgets every reclaim credential for this Game on this browser (ADR 0019). */
export function clearGameCredentials(gameId: string): void {
  clearSeatTokens(gameId)
  clearClientKey(gameId)
}
