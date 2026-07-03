import { expect, test } from '@playwright/test'
import {
  activatePlayerOnDevice,
  addPlayerOnDevice,
  installWsCapture,
  openDeviceSeats,
  readSeatPlayerIds,
} from '../helpers/device'
import { closePlayers, openSharedDeviceLobby } from '../helpers/contexts'
import { createTestGame } from '../helpers/gameFactory'
import {
  balanceTeams,
  enterLobby,
  joinByCode,
  lockRoster,
  setEntriesPerPlayer,
  setPlayFormat,
} from '../helpers/lobby'
import {
  startPlay,
  submitAllEntriesOnPage,
  submitAllEntriesWithHandoff,
} from '../helpers/play'

async function openFourSeatSharedLobby(
  browser: import('@playwright/test').Browser,
  request: import('@playwright/test').APIRequestContext,
) {
  const lobby = await openSharedDeviceLobby(browser, request)
  await addPlayerOnDevice(lobby.host.page, 'Local2')

  const guest2Context = await browser.newContext()
  const guest2Page = await guest2Context.newPage()
  await joinByCode(guest2Page, lobby.joinCode, 'Guest2')

  return { ...lobby, guest2: { context: guest2Context, page: guest2Page } }
}

test(
  'E2E-B03: host adds second seat and On this device shows both',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openSharedDeviceLobby(browser, request)
    const { host, remote } = lobby

    await addPlayerOnDevice(host.page, 'Local2')

    await openDeviceSeats(host.page)
    await expect(
      host.page.getByRole('listitem').filter({ hasText: 'Host' }),
    ).toBeVisible()
    await expect(
      host.page.getByRole('listitem').filter({ hasText: 'Local2' }),
    ).toBeVisible()
    await expect(host.page.getByText('3 in the lobby')).toBeVisible()
    await expect(remote.page.getByText('3 in the lobby')).toBeVisible()
    await expect(remote.page.getByText(/on this device/)).not.toBeVisible()

    await closePlayers([host, remote])
  },
)

test(
  'E2E-B04: remote guest joins while host holds two local seats',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openSharedDeviceLobby(browser, request)
    const { host, remote } = lobby

    await addPlayerOnDevice(host.page, 'Local2')

    await expect(host.page.getByText('3 in the lobby')).toBeVisible()
    await expect(remote.page.getByText('3 in the lobby')).toBeVisible()
    await expect(remote.page.getByText('Remote', { exact: true })).toBeVisible()
    await expect(remote.page.getByText(/on this device/)).not.toBeVisible()

    await closePlayers([host, remote])
  },
)

test(
  'E2E-B06: shared device host and remote guests through submission handoff',
  { tag: '@full' },
  async ({ browser, request }) => {
    const { host, remote, guest2 } = await openFourSeatSharedLobby(
      browser,
      request,
    )

    await balanceTeams(host.page, [
      ['Host', 'Team 1'],
      ['Local2', 'Team 1'],
      ['Remote', 'Team 2'],
      ['Guest2', 'Team 2'],
    ])
    await lockRoster(host.page)

    await submitAllEntriesWithHandoff(host.page, 3, [
      { nickname: 'Host', prefix: 'Host' },
      { nickname: 'Local2', prefix: 'Local2' },
    ])
    await submitAllEntriesOnPage(remote.page, 'Remote')
    await submitAllEntriesOnPage(guest2.page, 'Guest2')

    await startPlay(host.page)
    await expect(host.page.getByText(/Round 1/)).toBeVisible()

    await closePlayers([host, remote])
    await guest2.context.close()
  },
)

test(
  'E2E-H12: non-active shared-device seat blocked until handoff',
  { tag: '@full' },
  async ({ browser, request }) => {
    const game = await createTestGame(request)
    const hostContext = await browser.newContext()
    await installWsCapture(hostContext)
    const hostPage = await hostContext.newPage()

    await hostPage.goto(`/?code=${game.joinCode}`)
    await enterLobby(hostPage, 'Host')
    await addPlayerOnDevice(hostPage, 'Local2')
    await setPlayFormat(hostPage, 'Free-for-all')
    await setEntriesPerPlayer(hostPage, 3)
    await lockRoster(hostPage)

    await submitAllEntriesWithHandoff(hostPage, 3, [
      { nickname: 'Host', prefix: 'Host' },
      { nickname: 'Local2', prefix: 'Local2' },
    ])
    await startPlay(hostPage)

    await expect(hostPage.getByText('Pass the device to')).toBeVisible({
      timeout: 10_000,
    })
    await expect(
      hostPage.getByRole('heading', { name: /— you're up/ }),
    ).toBeVisible()
    await expect(hostPage.getByText('Describe this')).not.toBeVisible()

    await hostContext.close()
  },
)

test(
  'E2E-H14: shared-device reload mid-handoff recovers the active-seat state',
  { tag: '@full' },
  async ({ browser, request }) => {
    const game = await createTestGame(request)
    const hostContext = await browser.newContext()
    await installWsCapture(hostContext)
    const hostPage = await hostContext.newPage()

    await hostPage.goto(`/?code=${game.joinCode}`)
    await enterLobby(hostPage, 'Host')
    await addPlayerOnDevice(hostPage, 'Local2')
    await setPlayFormat(hostPage, 'Free-for-all')
    await setEntriesPerPlayer(hostPage, 3)
    await lockRoster(hostPage)

    await submitAllEntriesWithHandoff(hostPage, 3, [
      { nickname: 'Host', prefix: 'Host' },
      { nickname: 'Local2', prefix: 'Local2' },
    ])
    await startPlay(hostPage)

    // Play opens on a handoff splash: the up-next seat must confirm before the Secret Entry shows.
    const heading = hostPage.getByRole('heading', { name: /— you're up/ })
    await expect(hostPage.getByText('Pass the device to')).toBeVisible({
      timeout: 10_000,
    })
    await expect(heading).toBeVisible()
    const upNext = /^(.+?) — you're up/
      .exec((await heading.textContent()) ?? '')?.[1]
      ?.trim()
    expect(upNext, 'could not read the up-next nickname').toBeTruthy()

    // Reload mid-handoff: the seat tokens + persisted activePlayerId drive a reclaimSeats, so the
    // same handoff splash (same up-next seat) returns and the Secret Entry stays hidden.
    await hostPage.reload()

    await expect(hostPage.getByText('Pass the device to')).toBeVisible({
      timeout: 15_000,
    })
    await expect(
      hostPage.getByRole('heading', {
        name: new RegExp(`${upNext ?? ''} — you're up`),
      }),
    ).toBeVisible({ timeout: 10_000 })
    await expect(hostPage.getByText('Describe this')).not.toBeVisible()

    await hostContext.close()
  },
)

test(
  'E2E-H13: non-host active seat on shared device can lock roster',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openSharedDeviceLobby(browser, request)
    const { host, remote, gameId } = lobby

    await addPlayerOnDevice(host.page, 'Local2')
    const seatIds = await readSeatPlayerIds(host.page, gameId)
    const local2Id = seatIds.find((id) => id !== seatIds[0])
    if (!local2Id) {
      throw new Error('E2E-H13: could not resolve Local2 player id')
    }

    await activatePlayerOnDevice(host.page, local2Id)

    const guest2Context = await browser.newContext()
    const guest2Page = await guest2Context.newPage()
    await joinByCode(guest2Page, lobby.joinCode, 'Guest2')

    await balanceTeams(host.page, [
      ['Host', 'Team 1'],
      ['Local2', 'Team 1'],
      ['Remote', 'Team 2'],
      ['Guest2', 'Team 2'],
    ])

    await host.page.getByRole('button', { name: /Lock & start/ }).click()
    await expect(
      host.page.getByRole('heading', { name: /toss in your \d+ entries/i }),
    ).toBeVisible({ timeout: 15_000 })

    await guest2Context.close()
    await closePlayers([host, remote])
  },
)
