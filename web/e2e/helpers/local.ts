import { expect, type Page } from '@playwright/test'
import {
  balanceTeams,
  expectNoTeamColumns,
  lockRoster,
  setEntriesPerPlayer,
  setPlayFormat,
  startLocalGame,
} from './lobby'

export const LOCAL_GAME_KEY = 'hat.localGame'

export async function addLocalPlayer(
  page: Page,
  nickname: string,
): Promise<void> {
  await page.getByRole('button', { name: '+ Add player' }).click()
  await page.getByPlaceholder("Player's name").fill(nickname)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText(nickname, { exact: true })).toBeVisible({
    timeout: 10_000,
  })
}

export async function openLocalLobby(page: Page): Promise<void> {
  await page.goto('/')
  await startLocalGame(page)
}

export async function setupLocalTeamsLobby(
  page: Page,
  nicknames: string[],
  assignments: [string, string][],
  options: { entriesPerPlayer?: number } = {},
): Promise<void> {
  await openLocalLobby(page)
  for (const nickname of nicknames) {
    await addLocalPlayer(page, nickname)
  }
  if (options.entriesPerPlayer !== undefined) {
    await setEntriesPerPlayer(page, options.entriesPerPlayer)
  }
  await balanceTeams(page, assignments)
  await lockRoster(page)
}

export async function setupLocalFFALobby(
  page: Page,
  nicknames: string[],
  options: { entriesPerPlayer?: number } = {},
): Promise<void> {
  await openLocalLobby(page)
  for (const nickname of nicknames) {
    await addLocalPlayer(page, nickname)
  }
  await setPlayFormat(page, 'Free-for-all')
  await expectNoTeamColumns(page)
  if (options.entriesPerPlayer !== undefined) {
    await setEntriesPerPlayer(page, options.entriesPerPlayer)
  }
  await lockRoster(page)
}

export async function expectResumeSplash(page: Page): Promise<void> {
  await expect(
    page.getByText('You have a game in progress on this device.'),
  ).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: 'Resume game' })).toBeVisible()
}

export async function resumeLocalGame(page: Page): Promise<void> {
  await expectResumeSplash(page)
  await page.getByRole('button', { name: 'Resume game' }).click()
}

export async function abandonResumableGame(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Start over' }).click()
  await expect(
    page.getByText(
      'Return to the start screen? Your in-progress game will be abandoned.',
    ),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Abandon and return' }).click()
}

export async function readLocalGameStage(page: Page): Promise<string | null> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key)
    if (!raw) {
      return null
    }
    try {
      return (JSON.parse(raw) as { stage?: string }).stage ?? null
    } catch {
      return null
    }
  }, LOCAL_GAME_KEY)
}
