import type {
  APIRequestContext,
  Browser,
  BrowserContext,
  Page,
} from '@playwright/test'
import { createTestGame } from './gameFactory'
import { enterLobby, joinByCode } from './lobby'

export interface PlayerHandle {
  label: string
  context: BrowserContext
  page: Page
}

export async function openPlayerContext(
  browser: Browser,
  _label: string,
): Promise<PlayerHandle> {
  const context = await browser.newContext()
  const page = await context.newPage()
  return { label: _label, context, page }
}

export interface FourPlayerLobby {
  joinCode: string
  host: PlayerHandle
  guests: [PlayerHandle, PlayerHandle, PlayerHandle]
  all: PlayerHandle[]
}

export async function openFourPlayerGame(
  browser: Browser,
  request: APIRequestContext,
): Promise<FourPlayerLobby> {
  const game = await createTestGame(request)
  const host = await openPlayerContext(browser, 'Host')
  const guest1 = await openPlayerContext(browser, 'Guest1')
  const guest2 = await openPlayerContext(browser, 'Guest2')
  const guest3 = await openPlayerContext(browser, 'Guest3')

  await host.page.goto(`/?code=${game.joinCode}`)
  await host.page.getByRole('button', { name: 'Join game' }).click()
  await enterLobby(host.page, 'Host')

  await joinByCode(guest1.page, game.joinCode, 'Guest1')
  await joinByCode(guest2.page, game.joinCode, 'Guest2')
  await joinByCode(guest3.page, game.joinCode, 'Guest3')

  return {
    joinCode: game.joinCode,
    host,
    guests: [guest1, guest2, guest3],
    all: [host, guest1, guest2, guest3],
  }
}

export async function closePlayers(players: PlayerHandle[]): Promise<void> {
  await Promise.all(players.map((player) => player.context.close()))
}
