import type {
  APIRequestContext,
  Browser,
  BrowserContext,
  Page,
} from '@playwright/test'
import { createTestGame } from './gameFactory'
import { installWsCapture } from './device'
import { enterLobby, joinByCode } from './lobby'

export interface PlayerHandle {
  label: string
  context: BrowserContext
  page: Page
}

export async function openPlayerContext(
  browser: Browser,
  _label: string,
  options: { captureWs?: boolean } = {},
): Promise<PlayerHandle> {
  const context = await browser.newContext()
  if (options.captureWs) {
    await installWsCapture(context)
  }
  const page = await context.newPage()
  return { label: _label, context, page }
}

export interface FourPlayerLobby {
  joinCode: string
  gameId: string
  host: PlayerHandle
  guests: [PlayerHandle, PlayerHandle, PlayerHandle]
  all: PlayerHandle[]
}

export interface ThreePlayerLobby {
  joinCode: string
  gameId: string
  host: PlayerHandle
  guests: [PlayerHandle, PlayerHandle]
  all: PlayerHandle[]
}

export interface TwoPlayerLobby {
  joinCode: string
  gameId: string
  host: PlayerHandle
  guest: PlayerHandle
  all: PlayerHandle[]
}

export interface SharedDeviceLobby {
  joinCode: string
  gameId: string
  host: PlayerHandle
  remote: PlayerHandle
}

async function joinHost(host: PlayerHandle, joinCode: string): Promise<void> {
  // Opening a ?code= link auto-resolves the join code and lands straight on the prefilled
  // nickname screen (no "Join game" tap), so just name the seat and enter the lobby.
  await host.page.goto(`/?code=${joinCode}`)
  await enterLobby(host.page, 'Host')
}

export async function openFourPlayerGame(
  browser: Browser,
  request: APIRequestContext,
  timers?: { turnDurationSec?: number; intermissionDurationSec?: number },
): Promise<FourPlayerLobby> {
  const game = await createTestGame(request, timers)
  const host = await openPlayerContext(browser, 'Host')
  const guest1 = await openPlayerContext(browser, 'Guest1')
  const guest2 = await openPlayerContext(browser, 'Guest2')
  const guest3 = await openPlayerContext(browser, 'Guest3')

  await joinHost(host, game.joinCode)

  await joinByCode(guest1.page, game.joinCode, 'Guest1')
  await joinByCode(guest2.page, game.joinCode, 'Guest2')
  await joinByCode(guest3.page, game.joinCode, 'Guest3')

  return {
    joinCode: game.joinCode,
    gameId: game.id,
    host,
    guests: [guest1, guest2, guest3],
    all: [host, guest1, guest2, guest3],
  }
}

export async function openTwoPlayerGame(
  browser: Browser,
  request: APIRequestContext,
  timers?: { turnDurationSec?: number; intermissionDurationSec?: number },
): Promise<TwoPlayerLobby> {
  const game = await createTestGame(request, timers)
  const host = await openPlayerContext(browser, 'Host')
  const guest = await openPlayerContext(browser, 'Guest')

  await joinHost(host, game.joinCode)
  await joinByCode(guest.page, game.joinCode, 'Guest')

  return {
    joinCode: game.joinCode,
    gameId: game.id,
    host,
    guest,
    all: [host, guest],
  }
}

export async function openThreePlayerGame(
  browser: Browser,
  request: APIRequestContext,
): Promise<ThreePlayerLobby> {
  const game = await createTestGame(request)
  const host = await openPlayerContext(browser, 'Host')
  const guest1 = await openPlayerContext(browser, 'Guest1')
  const guest2 = await openPlayerContext(browser, 'Guest2')

  await joinHost(host, game.joinCode)
  await joinByCode(guest1.page, game.joinCode, 'Guest1')
  await joinByCode(guest2.page, game.joinCode, 'Guest2')

  return {
    joinCode: game.joinCode,
    gameId: game.id,
    host,
    guests: [guest1, guest2],
    all: [host, guest1, guest2],
  }
}

export async function openSharedDeviceLobby(
  browser: Browser,
  request: APIRequestContext,
): Promise<SharedDeviceLobby> {
  const game = await createTestGame(request)
  const host = await openPlayerContext(browser, 'Host', { captureWs: true })
  const remote = await openPlayerContext(browser, 'Remote')

  await joinHost(host, game.joinCode)
  await joinByCode(remote.page, game.joinCode, 'Remote')

  return {
    joinCode: game.joinCode,
    gameId: game.id,
    host,
    remote,
  }
}

export async function closePlayers(players: PlayerHandle[]): Promise<void> {
  await Promise.all(players.map((player) => player.context.close()))
}
