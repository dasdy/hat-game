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
  await expect(page.getByText(/Joining game [A-Z0-9]+/)).toBeVisible()
  const joinCode =
    (await page.getByText(/Joining game [A-Z0-9]+/).textContent())?.match(
      /Joining game ([A-Z0-9]+)/,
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
    .locator('button')
    .filter({ has: hostPage.getByText(nickname, { exact: true }) })
    .first()
    .click()
  const teamColumn = hostPage.locator('div.min-h-\\[232px\\]').filter({
    has: hostPage.getByRole('button', { name: new RegExp(`^${teamName}`) }),
  })
  await teamColumn
    .getByRole('button', { name: new RegExp(`move ${nickname} here`) })
    .click()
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
  for (let guard = 0; guard < 20; guard += 1) {
    const current = Number((await value.textContent()) ?? '0')
    if (Number.isNaN(current) || current === count) {
      return
    }
    if (current > count) {
      if (await decrement.isDisabled()) {
        return
      }
      await decrement.click()
    } else {
      await increment.click()
    }
  }
  throw new Error(`setEntriesPerPlayer: could not reach ${String(count)}`)
}

export async function lockRoster(hostPage: Page): Promise<void> {
  await hostPage.getByRole('button', { name: /Lock & start/ }).click()
  await expect(
    hostPage.getByRole('heading', { name: /toss in your \d+ entries/i }),
  ).toBeVisible({ timeout: 15_000 })
}
