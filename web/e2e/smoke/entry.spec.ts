import { expect, test } from '@playwright/test'
import { expectLobby } from '../helpers/assertions'
import { SHORT_TIMERS, createTestGame } from '../helpers/gameFactory'
import {
  createGameViaUI,
  enterLobby,
  joinByCode,
  startLocalGame,
} from '../helpers/lobby'

test(
  'E2E-A01: splash create reaches configuration lobby',
  { tag: '@smoke' },
  async ({ page }) => {
    await page.goto('/')
    const joinCode = await createGameViaUI(page)
    expect(joinCode).toMatch(/^[A-Z0-9]+$/)
    await enterLobby(page, 'Host')
    await expectLobby(page)
  },
)

test(
  'E2E-A02: join by code from second device',
  { tag: '@smoke' },
  async ({ browser, request }) => {
    const game = await createTestGame(request)
    const hostContext = await browser.newContext()
    const guestContext = await browser.newContext()
    const host = await hostContext.newPage()
    const guest = await guestContext.newPage()

    // Opening a ?code= link auto-resolves straight to the nickname screen (no Join tap).
    await host.goto(`/?code=${game.joinCode}`)
    await enterLobby(host, 'Host')

    await joinByCode(guest, game.joinCode, 'Guest')
    await expect(host.getByText('2 in the lobby')).toBeVisible()
    await expect(guest.getByText('2 in the lobby')).toBeVisible()

    await hostContext.close()
    await guestContext.close()
  },
)

test(
  'E2E-A03: local play reaches configuration without join code',
  { tag: '@smoke' },
  async ({ page }) => {
    await startLocalGame(page)
    await expect(page.getByText('Code', { exact: true })).not.toBeVisible()
    await expect(page.getByText('1 in the lobby')).toBeVisible()
  },
)

test(
  'E2E-A06: offline reload shows splash after service worker caches assets',
  {
    tag: '@smoke',
  },
  async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'allow' })
    const page = await context.newPage()

    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'The Hat' })).toBeVisible()

    await page.waitForFunction(
      `navigator.serviceWorker && navigator.serviceWorker.controller`,
      { timeout: 15_000 },
    )

    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'The Hat' })).toBeVisible()

    await context.close()
  },
)

test(
  'E2E-A07: create API accepts custom game timers',
  { tag: '@smoke' },
  async ({ request }) => {
    const game = await createTestGame(request, {
      turnDurationSec: 3,
      intermissionDurationSec: 1,
    })
    expect(game.id).toBeTruthy()
    expect(game.joinCode).toMatch(/^[A-Z0-9]+$/)
    expect(game.link).toContain(game.joinCode)
    expect(SHORT_TIMERS.turnDurationSec).toBe(5)
  },
)
