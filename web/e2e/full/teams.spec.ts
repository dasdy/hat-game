import { expect, test } from '@playwright/test'
import { closePlayers, openFourPlayerGame } from '../helpers/contexts'
import { addLocalPlayer, openLocalLobby } from '../helpers/local'
import {
  addTeam,
  assignPlayerToTeam,
  balanceTeams,
  expectLockStartDisabled,
  expectLockStartEnabled,
  expectPlayerOnBench,
  expectPlayerOnTeam,
  expectStartBlocked,
  expectTeamName,
  pickOwnTeam,
  removeEmptyTeam,
  renameTeam,
  resetTeams,
  shuffleTeams,
} from '../helpers/lobby'

test(
  'E2E-C01: host add team propagates new column to all clients',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host, all } = lobby

    await addTeam(host.page)
    await expectTeamName(host.page, 'Team 3')

    for (const player of lobby.guests) {
      await expectTeamName(player.page, 'Team 3')
    }

    await closePlayers(all)
  },
)

test(
  'E2E-C02: host removes empty team',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host, all } = lobby

    await addTeam(host.page)
    await removeEmptyTeam(host.page, 'Team 3')

    await expect(
      host.page.getByRole('button', { name: /^Team 3/ }),
    ).not.toBeVisible()

    await closePlayers(all)
  },
)

test(
  'E2E-C03: host rename team propagates to all clients',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host, all } = lobby

    await renameTeam(host.page, 'Team 1', 'Red Squad')

    for (const player of all) {
      await expectTeamName(player.page, 'Red Squad')
    }

    await closePlayers(all)
  },
)

test(
  'E2E-C04: host assign player updates all perspectives',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host, all } = lobby

    await assignPlayerToTeam(host.page, 'Guest3', 'Team 2')

    for (const player of all) {
      await expectPlayerOnTeam(player.page, 'Guest3', 'Team 2')
    }

    await closePlayers(all)
  },
)

test(
  'E2E-C05: guest pick team updates host view',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host, guests, all } = lobby
    const guest = guests[0]

    await pickOwnTeam(guest.page, 'Team 1', 'Guest1')

    await expectPlayerOnTeam(host.page, 'Guest1', 'Team 1')
    await expectPlayerOnTeam(guest.page, 'Guest1', 'Team 1')

    await closePlayers(all)
  },
)

test(
  'E2E-C06: start blocked while player unassigned shows reason',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host, all } = lobby

    await assignPlayerToTeam(host.page, 'Host', 'Team 1')
    await assignPlayerToTeam(host.page, 'Guest1', 'Team 1')
    await assignPlayerToTeam(host.page, 'Guest2', 'Team 2')

    await expectLockStartDisabled(host.page)
    await expectStartBlocked(host.page, /still need a team/)

    await closePlayers(all)
  },
)

test(
  'E2E-C07: start blocked while team has fewer than two players',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host, all } = lobby

    await assignPlayerToTeam(host.page, 'Host', 'Team 1')
    await assignPlayerToTeam(host.page, 'Guest1', 'Team 2')
    await assignPlayerToTeam(host.page, 'Guest2', 'Team 2')
    await assignPlayerToTeam(host.page, 'Guest3', 'Team 2')

    await expectLockStartDisabled(host.page)
    await expectStartBlocked(host.page, /Team 1 needs at least 2 players/)

    await closePlayers(all)
  },
)

test(
  'E2E-C08: start enabled when all teams have two or more players',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host, all } = lobby

    await balanceTeams(host.page, [
      ['Host', 'Team 1'],
      ['Guest1', 'Team 1'],
      ['Guest2', 'Team 2'],
      ['Guest3', 'Team 2'],
    ])

    await expectLockStartEnabled(host.page)

    await closePlayers(all)
  },
)

test(
  'E2E-B02: four devices see team assignments everywhere',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host, all } = lobby

    await balanceTeams(host.page, [
      ['Host', 'Team 1'],
      ['Guest1', 'Team 1'],
      ['Guest2', 'Team 2'],
      ['Guest3', 'Team 2'],
    ])

    for (const player of all) {
      await expectPlayerOnTeam(player.page, 'Host', 'Team 1')
      await expectPlayerOnTeam(player.page, 'Guest1', 'Team 1')
      await expectPlayerOnTeam(player.page, 'Guest2', 'Team 2')
      await expectPlayerOnTeam(player.page, 'Guest3', 'Team 2')
    }

    await closePlayers(all)
  },
)

// Bulk roster commands (issue 96) on the Local path. Deterministic because LocalEngineTransport
// injects identityShuffle under navigator.webdriver (ADR 0015), so the deal is the shared
// fixture's 4-players-across-2-teams split. The Online path has no such escape hatch — it faces
// the real rand.Shuffle — so it is covered by the Go handler tests instead.
test(
  'E2E-C09: local host shuffles the bench onto teams, then clears it',
  { tag: '@full' },
  async ({ page }) => {
    await openLocalLobby(page)
    for (const nickname of ['Guest1', 'Guest2', 'Guest3']) {
      await addLocalPlayer(page, nickname)
    }
    for (const nickname of ['Host', 'Guest1', 'Guest2', 'Guest3']) {
      await expectPlayerOnBench(page, nickname)
    }

    await shuffleTeams(page)

    await expectPlayerOnTeam(page, 'Host', 'Team 1')
    await expectPlayerOnTeam(page, 'Guest1', 'Team 2')
    await expectPlayerOnTeam(page, 'Guest2', 'Team 1')
    await expectPlayerOnTeam(page, 'Guest3', 'Team 2')
    await expectLockStartEnabled(page)

    // The Bench box survives its own emptying, so both controls stay reachable.
    await resetTeams(page)
    for (const nickname of ['Host', 'Guest1', 'Guest2', 'Guest3']) {
      await expectPlayerOnBench(page, nickname)
    }
    await expectLockStartDisabled(page)

    await page.goto('/')
  },
)
