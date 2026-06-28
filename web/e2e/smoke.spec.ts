import { expect, test, type Page } from '@playwright/test'

async function enterLobby(page: Page, nickname: string): Promise<void> {
  await page.getByLabel('Your nickname').fill(nickname)
  await page.getByRole('button', { name: 'Enter lobby ▶' }).click()
  await expect(page.getByRole('heading', { name: 'Lobby' })).toBeVisible()
}

test('create API accepts custom game timers', async ({ request }) => {
  const response = await request.post('/api/games', {
    data: { turnDurationSec: 3, intermissionDurationSec: 1 },
  })
  expect(response.ok()).toBeTruthy()

  const game = (await response.json()) as {
    id: string
    joinCode: string
    link: string
  }
  expect(game.id).toBeTruthy()
  expect(game.joinCode).toMatch(/^[A-Z0-9]+$/)
  expect(game.link).toContain(game.joinCode)
})

test('host and guest meet in the lobby', async ({ browser }) => {
  const hostContext = await browser.newContext()
  const guestContext = await browser.newContext()
  const host = await hostContext.newPage()
  const guest = await guestContext.newPage()

  await host.goto('/')
  await host.getByRole('button', { name: '+ Create game' }).click()
  await expect(host.getByText(/Joining game [A-Z0-9]+/)).toBeVisible()

  const joinCode =
    (await host.getByText(/Joining game [A-Z0-9]+/).textContent())?.match(
      /Joining game ([A-Z0-9]+)/,
    )?.[1] ?? ''
  expect(joinCode).not.toBe('')

  await enterLobby(host, 'Host')
  await expect(host.getByText('1 in the lobby')).toBeVisible()

  await guest.goto('/')
  await guest.getByLabel('Join with a code').fill(joinCode)
  await guest.getByRole('button', { name: 'Join game' }).click()
  await enterLobby(guest, 'Guest')

  await expect(host.getByText('2 in the lobby')).toBeVisible()
  await expect(guest.getByText('2 in the lobby')).toBeVisible()
  await expect(host.getByText('Host', { exact: true })).toBeVisible()
  await expect(guest.getByText('Guest', { exact: true })).toBeVisible()

  await hostContext.close()
  await guestContext.close()
})

test('dev prototype routes are not served in production', async ({ page }) => {
  for (const path of ['/drawing-demo', '/toybox', '/screenshots/splash']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: 'The Hat' })).toBeVisible()
    await expect(page.getByText('Flow 1 · Toybox')).not.toBeVisible()
  }
})
