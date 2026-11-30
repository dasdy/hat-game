import { expect, test } from '@playwright/test'
import { closePlayers, openFourPlayerGame } from '../helpers/contexts'
import { balanceTeams } from '../helpers/lobby'
import { ASSERT_MS } from '../helpers/timeouts'

test(
  'E2E-H14: offline play blocks commands with feedback',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host } = lobby

    await balanceTeams(host.page, [
      ['Host', 'Team 1'],
      ['Guest1', 'Team 1'],
      ['Guest2', 'Team 2'],
      ['Guest3', 'Team 2'],
    ])

    await host.page.context().setOffline(true)
    await host.page.evaluate(() => {
      window.dispatchEvent(new Event('offline'))
    })
    await expect(
      host.page.getByText('Disconnected — trying to recover'),
    ).toBeVisible({ timeout: ASSERT_MS })
    await expect(
      host.page.getByRole('button', { name: /Lock teams & write words/ }),
    ).toBeDisabled()

    await closePlayers(lobby.all)
  },
)
