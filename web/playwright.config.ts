import { defineConfig } from '@playwright/test'
import { ACTION_MS, ASSERT_MS } from './e2e/helpers/timeouts'

const port = 9876
const baseURL = `http://127.0.0.1:${String(port)}`
const addr = `127.0.0.1:${String(port)}`

// CI runs `make build` before Playwright; locally the webServer bootstraps the binary.
// HAT_DETERMINISTIC_ROTATION pins the identity Turn-rotation order (issue 71, ADR 0015) so
// scoring and handoff assertions stay reproducible against the real binary.
const serverCommand = process.env.CI
  ? `bash -c "cd .. && ADDR=${addr} HAT_DETERMINISTIC_ROTATION=1 ./bin/hat"`
  : `bash -c "cd .. && make build && ADDR=${addr} HAT_DETERMINISTIC_ROTATION=1 ./bin/hat"`

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 120_000,
  reporter: [['list'], ['html', { open: 'never' }]],
  expect: {
    timeout: ASSERT_MS,
  },
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: ACTION_MS,
    navigationTimeout: 15_000,
  },
  webServer: {
    command: serverCommand,
    url: `${baseURL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
