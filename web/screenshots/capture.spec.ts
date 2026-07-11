import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const specDir = path.dirname(fileURLToPath(import.meta.url))
const screenshotManifest = JSON.parse(
  readFileSync(path.join(specDir, 'manifest.json'), 'utf8'),
) as { id: string; filename: string; height?: number }[]

const outputDir = path.join(specDir, '../../docs/screenshots')

for (const { id, filename, height } of screenshotManifest) {
  test(id, async ({ page }) => {
    if (height) {
      // Tall screens (e.g. the Lobby) clip at the default 800px viewport because the gallery is a
      // fixed-height scroll container; grow the viewport so the whole screen is captured.
      const width = page.viewportSize()?.width ?? 1280
      await page.setViewportSize({ width, height })
    }
    await page.goto(`/screenshots/${id}`)
    await expect(page.locator('[data-screenshot-ready]')).toBeVisible()
    await page.screenshot({ path: path.join(outputDir, filename) })
  })
}
