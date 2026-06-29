import { expect, test } from '@playwright/test'
import {
  expectNoPlayFormatControls,
  expectPlayerScore,
  expectReadOnlyPlayFormat,
} from '../helpers/assertions'
import {
  closePlayers,
  openFourPlayerGame,
  openThreePlayerGame,
} from '../helpers/contexts'
import { createTestGame } from '../helpers/gameFactory'
import {
  assignPlayerToTeam,
  balanceTeams,
  enterLobby,
  expectLockStartDisabled,
  expectLockStartEnabled,
  expectNoTeamColumns,
  expectStartBlocked,
  expectTeamColumns,
  joinByCode,
  lockRoster,
  setPlayFormat,
} from '../helpers/lobby'
import { reachFFATurnInProgress } from '../helpers/play'

test(
  'E2E-D01: teams to FFA with assignments requires confirmation and hides teams',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host, all } = lobby

    await assignPlayerToTeam(host.page, 'Host', 'Team 1')
    await assignPlayerToTeam(host.page, 'Guest1', 'Team 1')

    await setPlayFormat(host.page, 'Free-for-all')
    await expect(
      host.page.getByText(/clears all team assignments/i),
    ).toBeVisible()

    await host.page.getByRole('button', { name: 'Switch' }).click()

    for (const player of all) {
      await expectNoTeamColumns(player.page)
    }

    await closePlayers(all)
  },
)

test(
  'E2E-D02: FFA switch clears assignments but keeps players seated',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host, all } = lobby

    await assignPlayerToTeam(host.page, 'Host', 'Team 1')
    await assignPlayerToTeam(host.page, 'Guest1', 'Team 1')
    await setPlayFormat(host.page, 'Free-for-all', { confirm: true })

    await expect(host.page.getByText('4 in the lobby')).toBeVisible()
    await expect(host.page.getByText('Host', { exact: true })).toBeVisible()
    await expect(host.page.getByText('Guest3', { exact: true })).toBeVisible()
    await expect(host.page.getByText(/Seat .* on a team/i)).not.toBeVisible()

    await closePlayers(all)
  },
)

test(
  'E2E-D03: FFA to teams returns columns without confirmation',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const { host, all } = lobby

    await setPlayFormat(host.page, 'Free-for-all')
    await setPlayFormat(host.page, 'Teams')

    await expectTeamColumns(host.page)
    await expect(
      host.page.getByText(/clears all team assignments/i),
    ).not.toBeVisible()

    await closePlayers(all)
  },
)

test(
  'E2E-D04: FFA start blocked at one player unblocks at two',
  { tag: '@full' },
  async ({ browser, request }) => {
    const game = await createTestGame(request)
    const hostContext = await browser.newContext()
    const guestContext = await browser.newContext()
    const host = await hostContext.newPage()
    const guest = await guestContext.newPage()

    // Opening a ?code= link auto-resolves and lands on the prefilled nickname screen
    // (no "Join game" tap).
    await host.goto(`/?code=${game.joinCode}`)
    await enterLobby(host, 'Solo')

    await setPlayFormat(host, 'Free-for-all')
    await expectLockStartDisabled(host)
    await expectStartBlocked(host, /Need at least 2 players/)

    await joinByCode(guest, game.joinCode, 'Guest')
    await expectLockStartEnabled(host)

    await hostContext.close()
    await guestContext.close()
  },
)

test(
  'E2E-D05: non-host sees read-only play format',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openFourPlayerGame(browser, request)
    const guest = lobby.guests[0]

    await expectReadOnlyPlayFormat(guest.page, 'Teams')

    await closePlayers(lobby.all)
  },
)

test(
  'E2E-D06: play format frozen after roster lock',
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
    await lockRoster(host.page)

    await expectNoPlayFormatControls(host.page)

    await closePlayers(all)
  },
)

test(
  'E2E-D07: FFA three players one turn credits describer plus two',
  { tag: '@full' },
  async ({ browser, request }) => {
    const lobby = await openThreePlayerGame(browser, request)
    const { describerPage, guesserPage } = await reachFFATurnInProgress(lobby, {
      creditNickname: 'Guest1',
    })

    await expect(describerPage.getByText('+3 this turn')).toBeVisible({
      timeout: 15_000,
    })
    await expect(async () => {
      await expectPlayerScore(guesserPage, 'Host', 2)
      await expectPlayerScore(guesserPage, 'Guest1', 1)
    }).toPass({ timeout: 15_000 })

    await closePlayers(lobby.all)
  },
)
