import { expect, test } from '@playwright/test'
import { createTestGame } from '../helpers/gameFactory'
import { enterLobby, joinByCode } from '../helpers/lobby'
import { closePlayers, openFourPlayerGame } from '../helpers/contexts'
import { reachTeamsTurnStarted } from '../helpers/play'
import { reloadLobbySession, reloadPlaySession } from '../helpers/reconnect'

test(
  'E2E-G01: guest reload mid-lobby restores seat',
  { tag: '@smoke' },
  async ({ browser, request }) => {
    const game = await createTestGame(request)
    const hostContext = await browser.newContext()
    const guestContext = await browser.newContext()
    const host = await hostContext.newPage()
    const guest = await guestContext.newPage()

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

test(
  'E2E-G01b: host create then refresh keeps Host seat',
  { tag: '@smoke' },
  async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: '+ Create game' }).click()
    await enterLobby(page, 'Host')
    await expect(page).toHaveURL(/\?code=[A-Z0-9]+/)
    await expect(page.getByText('1 in the lobby')).toBeVisible()
    await expect(
      page.getByRole('button', { name: /Lock teams & write words/ }),
    ).toBeVisible()

    await page.reload()
    await expect(page.getByText('1 in the lobby')).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText('Host', { exact: true })).toBeVisible()
    await expect(
      page.getByRole('button', { name: /Lock teams & write words/ }),
    ).toBeVisible()
  },
)

test(
  'E2E-G02: guest reload mid-play restores turn HUD',
  { tag: '@smoke' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request, {
      turnDurationsSec: [60, 60, 60],
      intermissionDurationSec: 2,
    })
    const guest = lobby.guests[0]

    await reachTeamsTurnStarted(lobby, { entriesPerPlayer: 3 })
    await reloadPlaySession(guest.page, {
      joinCode: lobby.joinCode,
      nickname: 'Guest1',
    })

    await expect(guest.page.getByText(/Round 1|Time!|'s turn ·/)).toBeVisible({
      timeout: 15_000,
    })

    await closePlayers(lobby.all)
  },
)
