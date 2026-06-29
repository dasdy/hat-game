import { test } from '@playwright/test'
import { expectNoRound2Controls, expectRound2Mode } from '../helpers/assertions'
import { closePlayers, openFourPlayerGame } from '../helpers/contexts'
import { balanceTeams, lockRoster, setRound2Mode } from '../helpers/lobby'

test(
  'E2E-E01: host toggles round two mode pre-lock on all clients',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host, guests, all } = lobby

    await setRound2Mode(host.page, 'Drawing')

    for (const player of all) {
      await expectRound2Mode(player.page, 'Drawing')
    }

    await setRound2Mode(host.page, 'Charades')

    for (const player of [host, ...guests]) {
      await expectRound2Mode(player.page, 'Charades')
    }

    await closePlayers(all)
  },
)

test(
  'E2E-E02: round two mode frozen after roster lock',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host, all } = lobby

    await setRound2Mode(host.page, 'Drawing')
    await balanceTeams(host.page, [
      ['Host', 'Team 1'],
      ['Guest1', 'Team 1'],
      ['Guest2', 'Team 2'],
      ['Guest3', 'Team 2'],
    ])
    await lockRoster(host.page)

    await expectNoRound2Controls(host.page)

    await closePlayers(all)
  },
)
