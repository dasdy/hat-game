import { expect, type Page } from '@playwright/test'
import { expectLobby } from './assertions'

export async function enterLobby(page: Page, nickname: string): Promise<void> {
  await page.getByLabel('Your nickname').fill(nickname)
  await page.getByRole('button', { name: 'Enter lobby ▶' }).click()
  await expectLobby(page)
}

export async function createGameViaUI(page: Page): Promise<string> {
  await page.goto('/')
  await page.getByRole('button', { name: '+ Create game' }).click()
  await expect(page.getByText(/Your game [A-Z0-9]+/)).toBeVisible()
  const joinCode =
    (await page.getByText(/Your game [A-Z0-9]+/).textContent())?.match(
      /Your game ([A-Z0-9]+)/,
    )?.[1] ?? ''
  if (!joinCode) {
    throw new Error('createGameViaUI: could not read join code')
  }
  return joinCode
}

export async function joinByCode(
  page: Page,
  joinCode: string,
  nickname: string,
): Promise<void> {
  await page.goto('/')
  await page.getByLabel('Join with a code').fill(joinCode)
  await page.getByRole('button', { name: 'Join game' }).click()
  await enterLobby(page, nickname)
}

export async function startLocalGame(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: 'Play on this device' }).click()
  await expectLobby(page)
}

export async function assignPlayerToTeam(
  hostPage: Page,
  nickname: string,
  teamName: string,
): Promise<void> {
  await hostPage
    .getByRole('button', { name: new RegExp(nickname) })
    .first()
    .click()
  await teamColumnFor(hostPage, teamName)
    .getByRole('button', { name: new RegExp(`move ${nickname} here`, 'i') })
    .click()
}

function teamColumnFor(page: Page, teamName: string) {
  return page.locator('[data-team-column]').filter({ hasText: teamName })
}

function teamHeader(page: Page, teamName: string) {
  return teamColumnFor(page, teamName).getByRole('button', {
    name: new RegExp(`^${teamName}`),
  })
}

export async function expectTeamName(
  page: Page,
  teamName: string,
): Promise<void> {
  await expect(teamColumnFor(page, teamName)).toBeVisible({ timeout: 15_000 })
}

// Bulk roster controls (issue 96). Host-only and Teams-only; the reset asks for confirmation
// while the shuffle applies straight away.
export async function shuffleTeams(hostPage: Page): Promise<void> {
  await hostPage.getByRole('button', { name: 'Shuffle players' }).click()
}

export async function resetTeams(hostPage: Page): Promise<void> {
  await hostPage.getByRole('button', { name: 'Everyone to the Bench' }).click()
  await hostPage.getByRole('button', { name: 'Clear teams' }).click()
}

export async function expectPlayerOnBench(
  page: Page,
  nickname: string,
): Promise<void> {
  await expect(
    benchBox(page).getByRole('button', { name: nickname, exact: true }),
  ).toBeVisible({ timeout: 15_000 })
}

function benchBox(page: Page) {
  return page.locator('div.border-dashed').filter({ hasText: '🎒 Bench' })
}

export async function balanceTeams(
  hostPage: Page,
  assignments: [nickname: string, teamName: string][],
): Promise<void> {
  for (const [nickname, teamName] of assignments) {
    await assignPlayerToTeam(hostPage, nickname, teamName)
  }
}

export async function setEntriesPerPlayer(
  hostPage: Page,
  count: number,
): Promise<void> {
  const stepper = hostPage
    .getByText('Entries each', { exact: true })
    .locator('xpath=..')
  const value = stepper.locator('span.text-3xl')
  const decrement = stepper.getByRole('button', { name: '–' })
  const increment = stepper.getByRole('button', { name: '+' })
  await expect(value).toBeVisible()
  for (let guard = 0; guard < 20; guard += 1) {
    const text = (await value.textContent())?.trim() ?? ''
    const current = Number(text)
    if (Number.isNaN(current)) {
      throw new Error(`setEntriesPerPlayer: could not parse value "${text}"`)
    }
    if (current === count) {
      return
    }
    if (current > count) {
      if (await decrement.isDisabled()) {
        throw new Error(
          `setEntriesPerPlayer: cannot go below ${String(current)} to reach ${String(count)}`,
        )
      }
      const next = current - 1
      await decrement.click()
      await expect(value).toHaveText(String(next))
    } else {
      const next = current + 1
      await increment.click()
      await expect(value).toHaveText(String(next))
    }
  }
  throw new Error(`setEntriesPerPlayer: could not reach ${String(count)}`)
}

export async function lockRoster(hostPage: Page): Promise<void> {
  await hostPage
    .getByRole('button', { name: /Lock teams & write words/ })
    .click()
  await expect(
    hostPage.getByRole('heading', { name: /toss in your \d+ entries/i }),
  ).toBeVisible({ timeout: 15_000 })
}

export async function addTeam(hostPage: Page): Promise<void> {
  await hostPage.getByRole('button', { name: 'Add a team' }).click()
}

export async function removeEmptyTeam(
  hostPage: Page,
  teamName: string,
): Promise<void> {
  const teamColumn = teamColumnFor(hostPage, teamName)
  await teamColumn.getByRole('button', { name: 'Remove team' }).click()
}

export async function renameTeam(
  hostPage: Page,
  teamName: string,
  newName: string,
): Promise<void> {
  await teamHeader(hostPage, teamName).click()
  const input = hostPage.locator(
    'input.border-ink.text-ink.min-w-0.flex-1.rounded-\\[10px\\]',
  )
  await input.fill(newName)
  await input.press('Enter')
}

export async function pickOwnTeam(
  guestPage: Page,
  teamName: string,
  nickname: string,
): Promise<void> {
  const moveHere = teamColumnFor(guestPage, teamName).getByRole('button', {
    name: new RegExp(`move ${nickname} here`, 'i'),
  })
  await expect(moveHere).toBeVisible({ timeout: 15_000 })
  await moveHere.click()
}

export async function setPlayFormat(
  hostPage: Page,
  format: 'Teams' | 'Free-for-all',
  options: { confirm?: boolean } = {},
): Promise<void> {
  const button = hostPage.getByRole('button', { name: format, exact: true })
  await button.scrollIntoViewIfNeeded()
  await button.click()
  if (options.confirm) {
    await hostPage.getByRole('button', { name: 'Switch' }).click()
  }
}

export async function setRound2Mode(
  hostPage: Page,
  mode: 'Charades' | 'Drawing',
): Promise<void> {
  // Exact: the Turn length button's accessible name also mentions the Round 2 mode.
  await hostPage.getByRole('button', { name: mode, exact: true }).click()
}

export async function expectLockStartDisabled(hostPage: Page): Promise<void> {
  await expect(
    hostPage.getByRole('button', { name: /Lock teams & write words/ }),
  ).toBeDisabled()
}

export async function expectLockStartEnabled(hostPage: Page): Promise<void> {
  await expect(
    hostPage.getByRole('button', { name: /Lock teams & write words/ }),
  ).toBeEnabled()
}

export async function expectStartBlocked(
  hostPage: Page,
  reason: RegExp,
): Promise<void> {
  await expect(hostPage.getByText(reason)).toBeVisible()
}

export async function expectPlayerOnTeam(
  page: Page,
  nickname: string,
  teamName: string,
): Promise<void> {
  await expect(
    teamColumnFor(page, teamName).getByRole('button', {
      name: nickname,
      exact: true,
    }),
  ).toBeVisible({ timeout: 15_000 })
}

export async function expectNoTeamColumns(page: Page): Promise<void> {
  await expect(
    page.getByRole('button', { name: 'Add a team' }),
  ).not.toBeVisible()
  await expect(page.getByText('🎒 Players', { exact: true })).toBeVisible()
}

export async function expectTeamColumns(page: Page): Promise<void> {
  await expectTeamName(page, 'Team 1')
  await expectTeamName(page, 'Team 2')
}
