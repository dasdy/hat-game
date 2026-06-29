import { expect, test } from '@playwright/test'
import { enterLobby } from '../helpers/lobby'
import { createTestGame } from '../helpers/gameFactory'

test(
  'E2E-B01: host and guest roster counts and nicknames sync',
  { tag: '@smoke' },
  async ({ browser, request }) => {
    const game = await createTestGame(request)
    const hostContext = await browser.newContext()
    const guestContext = await browser.newContext()
    const host = await hostContext.newPage()
    const guest = await guestContext.newPage()

    // Opening a ?code= link auto-resolves and lands on the prefilled nickname screen
    // (no "Join game" tap).
    await host.goto(`/?code=${game.joinCode}`)
    await enterLobby(host, 'Host')
    await expect(host.getByText('1 in the lobby')).toBeVisible()

    await guest.goto('/')
    await guest.getByLabel('Join with a code').fill(game.joinCode)
    await guest.getByRole('button', { name: 'Join game' }).click()
    await enterLobby(guest, 'Guest')

    await expect(host.getByText('2 in the lobby')).toBeVisible()
    await expect(guest.getByText('2 in the lobby')).toBeVisible()
    await expect(host.getByText('Host', { exact: true })).toBeVisible()
    await expect(guest.getByText('Guest', { exact: true })).toBeVisible()

    await hostContext.close()
    await guestContext.close()
  },
)
