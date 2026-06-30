import { expect, test } from '@playwright/test'
import {
  abandonResumableGame,
  addLocalPlayer,
  expectResumeSplash,
  openLocalLobby,
  resumeLocalGame,
  setupLocalFFALobby,
  setupLocalTeamsLobby,
} from '../helpers/local'
import {
  balanceTeams,
  expectNoTeamColumns,
  lockRoster,
  setEntriesPerPlayer,
} from '../helpers/lobby'
import {
  reachLocalTeamsTurn,
  startPlay,
  startTurn,
  submitAllEntries,
  submitAllEntriesWithHandoff,
  type SeatSubmission,
} from '../helpers/play'
import { handoffIfVisible } from '../helpers/handoff'

test(
  'E2E-A04: resume persisted local game after reload',
  { tag: '@full' },
  async ({ page }) => {
    await openLocalLobby(page)
    await addLocalPlayer(page, 'Player2')
    await page.getByRole('button', { name: 'Free-for-all' }).click()
    await setEntriesPerPlayer(page, 3)
    await lockRoster(page)

    await page.reload()
    await expectResumeSplash(page)
    await resumeLocalGame(page)

    await expect(
      page.getByRole('heading', { name: /toss in your \d+ entries/i }),
    ).toBeVisible({ timeout: 15_000 })

    await page.goto('/')
  },
)

test(
  'E2E-A05: start new confirms abandon of resumable local game',
  { tag: '@full' },
  async ({ page }) => {
    await openLocalLobby(page)
    await page.reload()
    await abandonResumableGame(page)

    await expect(
      page.getByRole('button', { name: 'Play on this device' }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Resume game' }),
    ).not.toBeVisible()

    const stored = await page.evaluate(() =>
      localStorage.getItem('hat.localGame'),
    )
    expect(stored).toBeNull()
  },
)

test(
  'E2E-B05: local FFA shows flat roster with three or more seats',
  { tag: '@full' },
  async ({ page }) => {
    await openLocalLobby(page)
    await addLocalPlayer(page, 'Player2')
    await addLocalPlayer(page, 'Player3')

    await page.getByRole('button', { name: 'Free-for-all' }).click()
    await expectNoTeamColumns(page)
    await expect(page.getByText('Players', { exact: true })).toBeVisible()
    await expect(page.getByText('3 in the lobby')).toBeVisible()
  },
)

test(
  'E2E-I05: local teams handoff through submission and one turn',
  { tag: '@full' },
  async ({ page }) => {
    await openLocalLobby(page)
    await addLocalPlayer(page, 'Player2')
    await addLocalPlayer(page, 'Player3')
    await addLocalPlayer(page, 'Player4')
    await balanceTeams(page, [
      ['Host', 'Team 1'],
      ['Player2', 'Team 1'],
      ['Player3', 'Team 2'],
      ['Player4', 'Team 2'],
    ])
    await setEntriesPerPlayer(page, 3)
    await lockRoster(page)

    const seats: SeatSubmission[] = [
      { nickname: 'Host', prefix: 'Host' },
      { nickname: 'Player2', prefix: 'Player2' },
      { nickname: 'Player3', prefix: 'Player3' },
      { nickname: 'Player4', prefix: 'Player4' },
    ]

    await reachLocalTeamsTurn(page, seats, { entriesPerPlayer: 3 })
  },
)

test(
  'E2E-I06: local reload mid-play resumes from localStorage',
  { tag: '@full' },
  async ({ page }) => {
    await setupLocalTeamsLobby(
      page,
      ['Player2', 'Player3', 'Player4'],
      [
        ['Host', 'Team 1'],
        ['Player2', 'Team 1'],
        ['Player3', 'Team 2'],
        ['Player4', 'Team 2'],
      ],
      { entriesPerPlayer: 3 },
    )

    const seats: SeatSubmission[] = [
      { nickname: 'Host', prefix: 'Host' },
      { nickname: 'Player2', prefix: 'Player2' },
      { nickname: 'Player3', prefix: 'Player3' },
      { nickname: 'Player4', prefix: 'Player4' },
    ]

    for (const seat of seats) {
      const heading = page.getByRole('heading', {
        name: new RegExp(`${seat.nickname} — you're up`),
      })
      if (await heading.isVisible().catch(() => false)) {
        await page
          .getByRole('button', {
            name: new RegExp(`I'm ${seat.nickname} — continue ▶`),
          })
          .click()
      }
      await submitAllEntries(page, 3, seat.prefix)
    }

    await startPlay(page)
    await expect(page.getByText(/Round 1/)).toBeVisible()

    await page.reload()
    await expectResumeSplash(page)
    await resumeLocalGame(page)
    await expect(page.getByText(/Round 1/)).toBeVisible({ timeout: 15_000 })
  },
)

test(
  'E2E-D08: local FFA handoff path with guesser credit',
  { tag: '@full' },
  async ({ page }) => {
    await setupLocalFFALobby(page, ['Player2', 'Player3'], {
      entriesPerPlayer: 3,
    })

    const seats: SeatSubmission[] = [
      { nickname: 'Host', prefix: 'Host' },
      { nickname: 'Player2', prefix: 'Player2' },
      { nickname: 'Player3', prefix: 'Player3' },
    ]
    await submitAllEntriesWithHandoff(page, 3, seats)
    await startPlay(page)
    await handoffIfVisible(page, 'Host', /Start my turn/)
    const startTurnButton = page.getByRole('button', { name: /Start my turn/ })
    if (await startTurnButton.isVisible().catch(() => false)) {
      await startTurn(page)
    }
    await page.getByRole('button', { name: 'Player2', exact: true }).click()
    await expect(page.getByText(/in hat/)).toBeVisible({ timeout: 10_000 })
  },
)
