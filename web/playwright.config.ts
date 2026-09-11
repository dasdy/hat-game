import { defineConfig } from '@playwright/test'
import { ACTION_MS, ASSERT_MS } from './e2e/helpers/timeouts'

const shard = process.env.HAT_E2E_SHARD
if (shard && !/^[1-9]\d*-of-[1-9]\d*$/.test(shard)) {
  throw new Error('HAT_E2E_SHARD must use the format i-of-n')
}

const port = Number(process.env.HAT_E2E_PORT ?? '9876')
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error('HAT_E2E_PORT must be a valid port')
}

const baseURL = `http://127.0.0.1:${String(port)}`
const addr = `127.0.0.1:${String(port)}`

// CI runs `make build` before Playwright; locally the webServer bootstraps the binary.
// HAT_DETERMINISTIC_ROTATION pins the identity Turn-rotation order (issue 71, ADR 0015) so
// scoring and handoff assertions stay reproducible against the real binary.
const serverCommand =
  process.env.CI !== undefined || process.env.HAT_E2E_PREBUILT !== undefined
    ? `bash -c "cd .. && ADDR=${addr} HAT_DETERMINISTIC_ROTATION=1 ./bin/hat"`
    : `bash -c "cd .. && make build && ADDR=${addr} HAT_DETERMINISTIC_ROTATION=1 ./bin/hat"`

export default defineConfig({
  testDir: './e2e',
  ...(shard ? { outputDir: `test-results/shard-${shard}` } : {}),
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 120_000,
  reporter: [
    ['list'],
    [
      'html',
      {
        open: 'never',
        ...(shard ? { outputFolder: `playwright-report/shard-${shard}` } : {}),
      },
    ],
  ],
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
    reuseExistingServer: shard ? false : !process.env.CI,
    timeout: 120_000,
  },
})
