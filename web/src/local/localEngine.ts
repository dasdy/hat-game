// Local game engine public API (issues 14–15, 59; ADR 0006).
//
// The engine was decomposed into focused modules under ./engine/ (issue 59).
// This file is the stable barrel: the public surface consumed by
// LocalEngineTransport.ts, useLocalGame.ts, localTurnClock.ts, and the tests is
// unchanged, and web/src/game/protocol.ts remains the shared UI/wire contract.
//
// Module map (each file documents the rules it owns and ADR 0006 gaps):
//   engine/types.ts        — LocalEngineState shape + constants
//   engine/util.ts         — id/shuffle/seq helpers
//   engine/lifecycle.ts    — createLocalGame + roster scaffolding
//   engine/persistence.ts  — localStorage round-trip
//   engine/rotation.ts     — turn rotation + describer selection
//   engine/hat.ts          — hat pool draw + penalty-hold merge
//   engine/scoring.ts      — score credit + point values
//   engine/view.ts         — snapshot / wire projections
//   engine/flow.ts         — stage/turn/round transitions + clock hooks
//   engine/guards.ts       — command guards + ok/err
//   engine/lobbyCommands.ts, engine/playCommands.ts, engine/dispatch.ts — commands

export type {
  EngineResult,
  HatEntry,
  LocalEngineState,
  LocalPlayer,
} from './engine/types'
export { createLocalGame } from './engine/lifecycle'
export {
  fromPersisted,
  persistState,
  restoreState,
  toPersisted,
} from './engine/persistence'
export { engineToGameView, toSnapshot } from './engine/view'
export { advanceIntermissions, expireTurns, handoffSafe } from './engine/flow'
export { dispatch } from './engine/dispatch'
