import { expect, test } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import screenshotManifest from './manifest.json'

const outputDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../docs/screenshots',
)

for (const { id, filename } of screenshotManifest) {
  test(id, async ({ page }) => {
    await page.goto(`/screenshots/${id}`)
    await expect(page.locator('[data-screenshot-ready]')).toBeVisible()
    await page.screenshot({ path: path.join(outputDir, filename) })
  })
}
