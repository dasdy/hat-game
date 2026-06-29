import type { Page } from '@playwright/test'
import { enterLobby } from './lobby'

export async function reloadLobbySession(
  page: Page,
  options: { joinCode: string; nickname: string },
): Promise<void> {
  await page.reload()
  await page.getByLabel('Join with a code').fill(options.joinCode)
  await page.getByRole('button', { name: 'Join game' }).click()
  await enterLobby(page, options.nickname)
}
