import { defineConfig } from '@playwright/test'

const port = 9876
const baseURL = `http://127.0.0.1:${String(port)}`
const addr = `127.0.0.1:${String(port)}`

// CI runs `make build` before Playwright; locally the webServer bootstraps the binary.
const serverCommand = process.env.CI
  ? `bash -c "cd .. && ADDR=${addr} ./bin/hat"`
  : `bash -c "cd .. && make build && ADDR=${addr} ./bin/hat"`

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  webServer: {
    command: serverCommand,
    url: `${baseURL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
