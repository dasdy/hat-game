import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const specDir = path.dirname(fileURLToPath(import.meta.url))
const screenshotManifest = JSON.parse(
  readFileSync(path.join(specDir, 'manifest.json'), 'utf8'),
) as { id: string; filename: string }[]

const outputDir = path.join(specDir, '../../docs/screenshots')

for (const { id, filename } of screenshotManifest) {
  test(id, async ({ page }) => {
    await page.goto(`/screenshots/${id}`)
    await expect(page.locator('[data-screenshot-ready]')).toBeVisible()
    await page.screenshot({ path: path.join(outputDir, filename) })
  })
}
