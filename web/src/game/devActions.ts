// Developer-mode action surface (issue 78, ADR 0017). Kept separate from the large GameActions
// tables (gameActions.ts): dev commands ride the low-level Command/send path instead. Both
// transports expose send(command) — WsTransport → GameConnection.sendCommand for online, and
// LocalEngineTransport.send → dispatch for local — so one binder serves both modes. The dev surface
// is import.meta.env.DEV-gated at the mount site, so real players never reach these.

import type { Command } from './protocol'

export interface DevActions {
  skipTimer(): void
  jumpToRound(): void
  jumpToFinished(): void
  demoFinished(): void
  fillEntries(): void
}

/** Anything that can relay a wire Command; both game transports satisfy this. */
export interface DevSendTarget {
  send(command: Command): boolean
}

// Takes a ref-like holder (mirrors bindLocalActions) so the transport is read lazily when a control
// fires, never during render.
export function bindDevActions(target: {
  current: DevSendTarget | null
}): DevActions {
  const send = (command: Command) => {
    target.current?.send(command)
  }
  return {
    skipTimer: () => {
      send({ type: 'devSkipTimer' })
    },
    jumpToRound: () => {
      send({ type: 'devJumpToRound' })
    },
    jumpToFinished: () => {
      send({ type: 'devJumpToFinished' })
    },
    demoFinished: () => {
      send({ type: 'devDemoFinished' })
    },
    fillEntries: () => {
      send({ type: 'devFillEntries' })
    },
  }
}
