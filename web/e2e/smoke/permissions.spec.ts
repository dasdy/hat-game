import { test } from '@playwright/test'
import {
  expectNoGotIt,
  expectNoLockRoster,
  expectWaitingForHost,
} from '../helpers/assertions'
import { closePlayers, openFourPlayerGame } from '../helpers/contexts'
import { reachTeamsTurnStarted } from '../helpers/play'

test(
  'E2E-H01: guest has no lock roster control',
  { tag: '@smoke' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const guest = lobby.guests[0]

    await expectWaitingForHost(guest.page)
    await expectNoLockRoster(guest.page)

    await closePlayers(lobby.all)
  },
)

test(
  'E2E-H08: non-describer has no Got it during play',
  { tag: '@smoke' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { otherPages } = await reachTeamsTurnStarted(lobby)

    for (const page of otherPages) {
      await expectNoGotIt(page)
    }

    await closePlayers(lobby.all)
  },
)
