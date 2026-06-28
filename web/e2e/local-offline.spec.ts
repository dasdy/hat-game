import { expect, test } from '@playwright/test'

test('repeat visit loads splash offline after service worker caches assets', async ({
  browser,
}) => {
  const context = await browser.newContext({ serviceWorkers: 'allow' })
  const page = await context.newPage()

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'The Hat' })).toBeVisible()

  await page.waitForFunction(
    `navigator.serviceWorker && navigator.serviceWorker.controller`,
    { timeout: 15_000 },
  )

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'The Hat' })).toBeVisible()

  await context.close()
})
