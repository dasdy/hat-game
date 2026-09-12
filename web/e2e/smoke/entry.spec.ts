import { expect, test } from '@playwright/test'
import { expectLobby } from '../helpers/assertions'
import { createGameViaUI, enterLobby, startLocalGame } from '../helpers/lobby'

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
