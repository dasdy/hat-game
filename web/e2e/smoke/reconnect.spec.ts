import { expect, test } from '@playwright/test'
import { createTestGame } from '../helpers/gameFactory'
import { enterLobby, joinByCode } from '../helpers/lobby'
import { reloadLobbySession } from '../helpers/reconnect'

test(
  'E2E-G01: guest reload mid-lobby restores seat',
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

    await joinByCode(guest, game.joinCode, 'Guest')
    await expect(host.getByText('2 in the lobby')).toBeVisible()

    await reloadLobbySession(guest, {
      joinCode: game.joinCode,
      nickname: 'Guest',
    })

    await expect(guest.getByText('Guest', { exact: true })).toBeVisible()
    await expect(host.getByText('2 in the lobby')).toBeVisible()
    await expect(guest.getByText('2 in the lobby')).toBeVisible()

    await hostContext.close()
    await guestContext.close()
  },
)
