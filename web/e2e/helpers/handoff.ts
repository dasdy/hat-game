import { expect, type Page } from '@playwright/test'
import { ACTION_MS, ASSERT_MS, ASSERT_SHORT_MS } from './timeouts'

export async function expectHandoffSplash(
  page: Page,
  nickname: string,
): Promise<void> {
  await expect(page.getByText('Pass the device to')).toBeVisible({
    timeout: ASSERT_MS,
  })
  await expect(
    page.getByRole('heading', { name: new RegExp(`${nickname} — you're up`) }),
  ).toBeVisible({ timeout: ASSERT_MS })
}

export async function confirmHandoff(
  page: Page,
  nickname: string,
  action = /continue ▶|Start my turn/,
): Promise<void> {
  const button = page.getByRole('button', { name: action })
  if (await button.isVisible().catch(() => false)) {
    await button.click({ timeout: ACTION_MS })
    return
  }
  await expect(
    page.getByRole('button', {
      name: new RegExp(`I'm ${nickname} — continue ▶`),
    }),
  ).toBeVisible({ timeout: ASSERT_SHORT_MS })
  await page
    .getByRole('button', {
      name: new RegExp(`I'm ${nickname} — continue ▶`),
    })
    .click({ timeout: ACTION_MS })
}

export async function performHandoff(
  page: Page,
  nickname: string,
  action?: RegExp,
): Promise<void> {
  await expectHandoffSplash(page, nickname)
  await confirmHandoff(page, nickname, action)
}

export async function handoffIfVisible(
  page: Page,
  nickname: string,
  action?: RegExp,
): Promise<void> {
  const heading = page.getByRole('heading', {
    name: new RegExp(`${nickname} — you're up`),
  })
  if (await heading.isVisible().catch(() => false)) {
    await confirmHandoff(page, nickname, action)
  }
}
