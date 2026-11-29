import { ApiError } from '../api'
import i18n from './index'

// errorKeys maps every stable, server-issued error code (ADR 0004) — from both HTTP responses
// and /ws error events — to its localized message key. Codes without an entry fall back to a
// generic message, so the UI degrades gracefully if the server adds a new one.
const errorKeys: Record<string, string> = {
  HEALTH_CHECK_FAILED: 'errors:healthCheckFailed',
  CREATE_FAILED: 'errors:createFailed',
  GAME_NOT_FOUND: 'errors:gameNotFound',
  NICKNAME_INVALID: 'errors:nicknameInvalid',
  WRONG_STAGE: 'errors:wrongStage',
  JOIN_FAILED: 'errors:joinFailed',
  NOT_HOST: 'errors:notHost',
  NOT_YOUR_PLAYER: 'errors:notYourPlayer',
  NOT_JOINED: 'errors:notJoined',
  TEAM_NOT_FOUND: 'errors:teamNotFound',
  TEAM_BOUNDS: 'errors:teamBounds',
  TEAM_NOT_EMPTY: 'errors:teamNotEmpty',
  ROSTER_NOT_READY: 'errors:rosterNotReady',
  NAME_INVALID: 'errors:nameInvalid',
  PLAYER_NOT_FOUND: 'errors:playerNotFound',
  CANNOT_REMOVE_HOST: 'errors:cannotRemoveHost',
  COMMAND_FAILED: 'errors:commandFailed',
  ENTRY_INVALID: 'errors:entryInvalid',
  ENTRY_LIMIT: 'errors:entryLimit',
  ENTRY_NOT_FOUND: 'errors:entryNotFound',
  NOT_DESCRIBER: 'errors:notDescriber',
  TURN_ALREADY_ACTIVE: 'errors:turnAlreadyActive',
  TURN_NOT_ACTIVE: 'errors:turnNotActive',
  HAT_EMPTY: 'errors:hatEmpty',
  SUPERSEDED: 'errors:superseded',
  KICKED: 'errors:kicked',
  SETTINGS_BOUNDS: 'errors:settingsBounds',
  NOT_TEAMS_FORMAT: 'errors:notTeamsFormat',
  ROSTER_LOCKED: 'errors:rosterLocked',
  ALREADY_JOINED: 'errors:alreadyJoined',
  NOT_YOUR_SEAT: 'errors:notYourSeat',
  NOT_HANDOFF_SAFE: 'errors:notHandoffSafe',
  INVALID_TOKEN: 'errors:invalidToken',
  REJOIN_REJECTED: 'errors:rejoinRejected',
  NOT_IN_INTERMISSION: 'errors:notInIntermission',
  NOT_IN_RECAP: 'errors:notInRecap',
  INVALID_OUTCOME: 'errors:invalidOutcome',
  INVALID_CREDIT: 'errors:invalidCredit',
  RATE_LIMITED: 'errors:rateLimited',
  REGISTRY_FULL: 'errors:registryFull',
}

/** translateErrorCode localizes a bare server error code, falling back to a generic message. */
export function translateErrorCode(
  code: string,
  params?: Record<string, string | number>,
): string {
  const key = errorKeys[code] ?? 'errors:unknown'
  return i18n.t(key, params ?? {})
}

/** translateApiError localizes a thrown error, mapping ApiError codes through translateErrorCode. */
export function translateApiError(err: unknown): string {
  if (err instanceof ApiError) {
    return translateErrorCode(err.code, err.params)
  }
  if (err instanceof Error) {
    return err.message
  }
  return i18n.t('errors:unknown')
}
