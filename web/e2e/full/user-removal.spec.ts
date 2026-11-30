import { expect, test } from '@playwright/test'
import { expectRosterLockedError } from '../helpers/assertions'
import {
  activatePlayerOnDevice,
  addPlayerOnDevice,
  openDeviceSeats,
  readSeatPlayerIds,
  removePlayerFromDevice,
} from '../helpers/device'
import { closePlayers, openSharedDeviceLobby } from '../helpers/contexts'
import { balanceTeams, lockRoster } from '../helpers/lobby'

test(
  'E2E-F01: remove non-host local seat updates roster everywhere',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openSharedDeviceLobby(browser, request)
    const { host, remote } = lobby

    await addPlayerOnDevice(host.page, 'Local2')

    await expect(host.page.getByText('3 in the lobby')).toBeVisible()
    await expect(remote.page.getByText('3 in the lobby')).toBeVisible()

    await removePlayerFromDevice(host.page, 'Local2')

    await expect(host.page.getByText('2 in the lobby')).toBeVisible()
    await expect(remote.page.getByText('2 in the lobby')).toBeVisible()
    await expect(
      remote.page.getByText('Local2', { exact: true }),
    ).not.toBeVisible()

    await closePlayers([host, remote])
  },
)

test(
  'E2E-F02: cannot remove host seat from shared device panel',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openSharedDeviceLobby(browser, request)
    const { host, remote } = lobby

    await addPlayerOnDevice(host.page, 'Local2')
    await openDeviceSeats(host.page)

    await expect(
      host.page.getByRole('button', { name: 'Remove Host from this device' }),
    ).not.toBeVisible()
    await expect(
      host.page.getByRole('button', { name: 'Remove Local2 from this device' }),
    ).toBeVisible()

    await closePlayers([host, remote])
  },
)

test(
  'E2E-F03: remote player has no shared-device removal panel',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openSharedDeviceLobby(browser, request)
    const { host, remote } = lobby

    await addPlayerOnDevice(host.page, 'Local2')

    await expect(remote.page.getByText(/on this device/)).not.toBeVisible()
    await expect(
      remote.page.getByRole('button', { name: /Remove .* from this device/ }),
    ).not.toBeVisible()

    await closePlayers([host, remote])
  },
)

test(
  'E2E-F04: remove active local seat reassigns to remaining seat',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openSharedDeviceLobby(browser, request)
    const { host, remote, gameId } = lobby

    await addPlayerOnDevice(host.page, 'Local2')
    const seatIds = await readSeatPlayerIds(host.page, gameId)
    const local2Id = seatIds.find((id) => id !== seatIds[0])
    if (!local2Id) {
      throw new Error('E2E-F04: could not resolve Local2 player id')
    }

    await activatePlayerOnDevice(host.page, local2Id)
    await removePlayerFromDevice(host.page, 'Local2')

    await expect(host.page.getByText('2 in the lobby')).toBeVisible()
    await expect(
      host.page.getByRole('button', { name: /Local2/ }),
    ).not.toBeVisible()
    await expect(
      host.page.getByRole('button', { name: /Lock teams & write words/ }),
    ).toBeVisible()

    await closePlayers([host, remote])
  },
)

test(
  'E2E-F05: add player rejected after roster lock',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openSharedDeviceLobby(browser, request)
    const { host, remote } = lobby

    await addPlayerOnDevice(host.page, 'Local2')

    const guest2Context = await browser.newContext()
    const guest2 = await guest2Context.newPage()
    await guest2.goto('/')
    await guest2.getByLabel('Join with a code').fill(lobby.joinCode)
    await guest2.getByRole('button', { name: 'Join game' }).click()
    await guest2.getByLabel('Your nickname').fill('Guest2')
    await guest2.getByRole('button', { name: 'Enter lobby ▶' }).click()

    await balanceTeams(host.page, [
      ['Host', 'Team 1'],
      ['Local2', 'Team 1'],
      ['Remote', 'Team 2'],
      ['Guest2', 'Team 2'],
    ])
    await lockRoster(host.page)

    const sent = await host.page.evaluate(() => {
      const hatWindow = window as typeof window & {
        __hatSendCommand?: (command: object) => boolean
      }
      return (
        hatWindow.__hatSendCommand?.({
          type: 'addPlayer',
          payload: { nickname: 'Late' },
        }) ?? false
      )
    })
    expect(sent).toBe(true)

    await expectRosterLockedError(host.page)

    await guest2Context.close()
    await closePlayers([host, remote])
  },
)
