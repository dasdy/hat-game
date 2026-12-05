import ConnectionBanner from '../../game/ConnectionBanner'
import FinishedView from '../../game/FinishedView'
import LobbyView from '../../game/LobbyView'
import PlayView from '../../game/PlayView'
import SplashView from '../../game/SplashView'
import SubmissionView from '../../game/SubmissionView'
import {
  describerView,
  drawingView,
  emptyCanvas,
  emptyStrokeTraffic,
  finishedView,
  guesserView,
  handoffView,
  intermissionView,
  lobbyView,
  noopActions,
  recapView,
  submissionView,
} from './mockViews'
import { useMockLobby } from './useMockLobby'

/**
 * The Toybox screens: a navigable rail of every game screen with mock data. Each screen renders a
 * *stage-level* shipped view (SplashView, LobbyView, SubmissionView, PlayView, FinishedView) and
 * picks its layout only through the GameView fixture in `./mockViews` -- the same routing the real
 * app runs. So any change to a shipped layout shows up here with no Toybox edit, and a screen can't
 * drift by composing sub-components or copying markup. `oxlint.config.ts` enforces the import
 * allowlist for `src/dev/toybox/**`.
 *
 * Actions are noops, except the Lobby's (see `useMockLobby`), so the rail stays clickable there.
 */

function noop(): void {
  // Toybox rail — callbacks are inert.
}

// ------------------------------------------------------------------------------ Splash

export function SplashScreen() {
  return (
    <SplashView
      busy={false}
      error={null}
      hasResumableGame={false}
      onCreate={noop}
      onJoin={noop}
      onPlayLocal={noop}
      onResumeLocal={noop}
      onAbandonResumableGame={noop}
    />
  )
}

// ------------------------------------------------------------------------------- Lobby

export function LobbyScreen() {
  const { view, actions } = useMockLobby(lobbyView)
  return (
    <LobbyView
      joinCode={view.joinCode}
      link={`${window.location.origin}/?code=${view.joinCode}`}
      status="joined"
      view={view}
      actions={actions}
      onLeave={noop}
    />
  )
}

// ------------------------------------------------------------------------------- Entry

export function EntryScreen() {
  return (
    <SubmissionView
      view={submissionView}
      actions={noopActions}
      onLeave={noop}
    />
  )
}

// ----------------------------------------------------------------------------- Handoff

export function HandoffScreen() {
  return (
    <PlayView
      view={handoffView}
      actions={noopActions}
      canvas={emptyCanvas}
      strokeTraffic={emptyStrokeTraffic}
      onLeave={noop}
    />
  )
}

// --------------------------------------------------------------------------- Describer

export function DescriberScreen() {
  return (
    <PlayView
      view={describerView}
      actions={noopActions}
      canvas={emptyCanvas}
      strokeTraffic={emptyStrokeTraffic}
      onLeave={noop}
    />
  )
}

// ----------------------------------------------------------------------------- Guesser

export function GuesserScreen() {
  return (
    <PlayView
      view={guesserView}
      actions={noopActions}
      canvas={emptyCanvas}
      strokeTraffic={emptyStrokeTraffic}
      onLeave={noop}
    />
  )
}

// ------------------------------------------------------------------------------- Recap

export function RecapScreen() {
  return (
    <PlayView
      view={recapView}
      actions={noopActions}
      canvas={emptyCanvas}
      strokeTraffic={emptyStrokeTraffic}
      onLeave={noop}
    />
  )
}

// ---------------------------------------------------------------------------- Scribble

export function ScribbleScreen() {
  return (
    <PlayView
      view={drawingView}
      actions={noopActions}
      canvas={emptyCanvas}
      strokeTraffic={emptyStrokeTraffic}
      onLeave={noop}
    />
  )
}

// --------------------------------------------------------------------------- Round score

export function RoundScoreScreen() {
  return (
    <PlayView
      view={intermissionView}
      actions={noopActions}
      canvas={emptyCanvas}
      strokeTraffic={emptyStrokeTraffic}
      onLeave={noop}
    />
  )
}

// ------------------------------------------------------------------------------- Final

export function FinalScreen() {
  return <FinishedView view={finishedView} onLeave={noop} />
}

// --------------------------------------------------------------------------- Reconnect

export function ReconnectScreen() {
  // The reconnect state is a sticky top banner over the running game, not a full screen — so show
  // the shipped ConnectionBanner above a dimmed sample play screen.
  return (
    <div className="relative min-h-full">
      <ConnectionBanner joinCode="HATX7" onRetry={noop} />
      <div className="pointer-events-none opacity-50">
        <PlayView
          view={guesserView}
          actions={noopActions}
          canvas={emptyCanvas}
          strokeTraffic={emptyStrokeTraffic}
          onLeave={noop}
        />
      </div>
    </div>
  )
}
