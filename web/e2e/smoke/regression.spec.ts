import { expect, test } from '@playwright/test'
import { expectHealth } from '../helpers/assertions'

test(
  'E2E-J01: dev prototype routes are not served in production',
  { tag: '@smoke' },
  async ({ page }) => {
    for (const path of ['/drawing-demo', '/toybox', '/screenshots/splash']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { name: 'The Hat' })).toBeVisible()
      await expect(page.getByText('Flow 1 · Toybox')).not.toBeVisible()
    }
  },
)

test(
  'E2E-J02: health endpoint is up',
  { tag: '@smoke' },
  async ({ request }) => {
    await expectHealth(request)
  },
)
