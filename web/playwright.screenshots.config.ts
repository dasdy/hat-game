import { defineConfig } from '@playwright/test'

const port = 5173
const baseURL = `http://localhost:${String(port)}`

export default defineConfig({
  testDir: './screenshots',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL,
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
  },
  webServer: {
    command: 'npm run dev',
    url: `${baseURL}/screenshots/splash`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
