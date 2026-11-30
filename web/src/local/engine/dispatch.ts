// Command router: maps a wire Command to the owning handler (ADR 0006).
// Owns: nothing rule-wise — it only decodes the command type and forwards to the
// lobby (Configuration/Submission) or play (Play) handler, returning WRONG_STAGE
// for anything unrecognized. protocol.ts is the shared UI/wire contract.

import type {
  Command,
  PlayFormat,
  ReviseTurnOutcomePayload,
} from '../../game/protocol'
import { err } from './guards'
import {
  handleActivatePlayer,
  handleAddPlayer,
  handleAddTeam,
  handleAssignTeam,
  handleLockRoster,
  handlePickTeam,
  handleRematch,
  handleRemovePlayer,
  handleRemoveTeam,
  handleRenamePlayer,
  handleRenameTeam,
  handleResetAssignments,
  handleSetPlayFormat,
  handleShuffleAssignments,
  handleSubmitEntry,
  handleEditEntry,
  handleRemoveEntry,
  handleUpdateSettings,
} from './lobbyCommands'
import {
  handleConfirmTurnRecap,
  handleGotIt,
  handlePenalty,
  handleReviseTurnOutcome,
  handleStartNextRound,
  handleStartPlay,
  handleStartTurn,
} from './playCommands'
import {
  handleDevDemoFinished,
  handleDevFillEntries,
  handleDevJumpToFinished,
  handleDevJumpToRound,
  handleDevSkipTimer,
} from './devCommands'
import type { EngineResult, LocalEngineState } from './types'
import type { ShuffleFn } from './util'

export function dispatch(
  state: LocalEngineState,
  command: Command,
  now = Date.now(),
  // shuffle randomizes the Turn-rotation order once at startPlay (issue 71, ADR 0015) and the
  // Team/Player lists in shuffleAssignments (issue 96). It defaults to identity so the engine core
  // is deterministic (Team 1 / Player 1 first) and existing tests keep a stable order; the
  // transport injects the real shuffle for live games.
  shuffle: ShuffleFn = (items) => items,
): EngineResult {
  switch (command.type) {
    case 'addPlayer':
      return handleAddPlayer(
        state,
        command.payload as { nickname: string },
        now,
      )
    case 'removePlayer':
      return handleRemovePlayer(
        state,
        command.payload as { playerId: string },
        now,
      )
    case 'renamePlayer':
      return handleRenamePlayer(
        state,
        command.payload as { playerId: string; name: string },
        now,
      )
    case 'pickTeam':
      return handlePickTeam(state, command.payload as { teamId: string }, now)
    case 'assignTeam':
      return handleAssignTeam(
        state,
        command.payload as { playerId: string; teamId: string },
        now,
      )
    case 'renameTeam':
      return handleRenameTeam(
        state,
        command.payload as { teamId: string; name: string },
        now,
      )
    case 'addTeam':
      return handleAddTeam(state, command.payload as { name?: string }, now)
    case 'removeTeam':
      return handleRemoveTeam(state, command.payload as { teamId: string }, now)
    case 'updateSettings':
      return handleUpdateSettings(
        state,
        command.payload as Record<string, unknown>,
        now,
      )
    case 'setPlayFormat':
      return handleSetPlayFormat(
        state,
        command.payload as { playFormat: PlayFormat },
        now,
      )
    case 'resetAssignments':
      return handleResetAssignments(state, now)
    case 'shuffleAssignments':
      return handleShuffleAssignments(state, now, shuffle)
    case 'lockRoster':
      return handleLockRoster(state, now)
    case 'rematch':
      return handleRematch(state, now)
    case 'submitEntry':
      return handleSubmitEntry(state, command.payload as { text: string }, now)
    case 'editEntry':
      return handleEditEntry(
        state,
        command.payload as { id: string; text: string },
        now,
      )
    case 'removeEntry':
      return handleRemoveEntry(state, command.payload as { id: string }, now)
    case 'activatePlayer':
      return handleActivatePlayer(
        state,
        command.payload as { playerId: string },
        now,
      )
    case 'startPlay':
      return handleStartPlay(state, now, shuffle)
    case 'startNextRound':
      return handleStartNextRound(state, now)
    case 'startTurn':
      return handleStartTurn(state, now)
    case 'gotIt':
      return handleGotIt(
        state,
        (command.payload as { guesserId?: string } | undefined)?.guesserId ??
          '',
        now,
      )
    case 'penalty':
      return handlePenalty(state, now)
    case 'reviseTurnOutcome':
      return handleReviseTurnOutcome(
        state,
        (command.payload as ReviseTurnOutcomePayload | undefined)?.revisions ??
          [],
        now,
      )
    case 'confirmTurnRecap':
      return handleConfirmTurnRecap(state, now)
    // Developer-mode fast-forward commands (issue 78, ADR 0017); reachable only from the
    // import.meta.env.DEV-gated dev surface.
    case 'devSkipTimer':
      return handleDevSkipTimer(state, now)
    case 'devJumpToRound':
      return handleDevJumpToRound(state, now)
    case 'devJumpToFinished':
      return handleDevJumpToFinished(state, now)
    case 'devDemoFinished':
      return handleDevDemoFinished(state, now)
    case 'devFillEntries':
      return handleDevFillEntries(state, now)
    default:
      return err('WRONG_STAGE')
  }
}
