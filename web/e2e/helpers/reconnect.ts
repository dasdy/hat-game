import { expect, type BrowserContext, type Page } from '@playwright/test'
import { enterLobby } from './lobby'
import {
  ASSERT_MS,
  HOST_TRANSFER_MS,
  POLL_INTERVAL_MS,
  RELOAD_POLL_MS,
} from './timeouts'

export async function reloadLobbySession(
  page: Page,
  options: { joinCode: string; nickname: string },
): Promise<void> {
  await page.reload()
  // With ?code= and a saved nickname, hard refresh resumes into the lobby without the splash
  // (ADR 0019).
  // Wait for whichever screen renders: an immediate isVisible() races the reload.
  const lobby = page.getByText(/\d+ in the lobby/)
  const joinCode = page.getByLabel('Join with a code')
  await expect(lobby.or(joinCode)).toBeVisible({ timeout: ASSERT_MS })
  if (await lobby.isVisible()) {
    return
  }
  await joinCode.fill(options.joinCode)
  await page.getByRole('button', { name: 'Join game' }).click()
  await enterLobby(page, options.nickname)
}

const PLAY_HUD =
  /Round \d+|Describe this|Got it|Start my turn|Resume — |\+\d+ this turn|Time!|Hat empty|Running score|'s turn ·|Confirm /

async function playHudVisible(page: Page): Promise<boolean> {
  return page
    .getByText(PLAY_HUD)
    .first()
    .isVisible()
    .catch(() => false)
}

export async function reloadPlaySession(
  page: Page,
  options?: { joinCode: string; nickname: string },
): Promise<void> {
  await page.reload()

  const reloadDeadline = Date.now() + RELOAD_POLL_MS
  while (Date.now() < reloadDeadline) {
    if (await playHudVisible(page)) {
      return
    }
    await page.waitForTimeout(POLL_INTERVAL_MS)
  }

  if (options) {
    await page.goto(`/?code=${options.joinCode}`)
    const needsNickname = await page
      .getByLabel('Your nickname')
      .isVisible()
      .catch(() => false)
    if (needsNickname) {
      await enterLobby(page, options.nickname)
    }
  }

  await expect(page.getByText(PLAY_HUD).first()).toBeVisible({
    timeout: ASSERT_MS,
  })
}

export async function disconnectContext(
  context: BrowserContext,
): Promise<void> {
  await context.close()
}

export async function openSecondTab(
  context: BrowserContext,
  url: string,
): Promise<Page> {
  const page = await context.newPage()
  await page.goto(url)
  return page
}

export async function waitForHostControls(page: Page): Promise<void> {
  await expect(
    page.getByRole('button', { name: /Lock teams & write words/ }),
  ).toBeVisible({
    timeout: HOST_TRANSFER_MS,
  })
}
