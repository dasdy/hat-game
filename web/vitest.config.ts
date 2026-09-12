import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
)

export default defineConfig({
  plugins: [react()],
  server: {
    fs: {
      allow: [repoRoot],
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test-setup.ts',
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**', 'screenshots/**'],
    coverage: {
      provider: 'v8',
      // text for humans; json-summary for CI artifacts and per-file diffs (issue 95).
      reporter: [['text', { skipFull: false }], 'text-summary', 'json-summary'],
      include: ['src/**/*.{ts,tsx}'],
      // Non-production dirs excluded from coverage metrics (issues 30, 45):
      // dev/ — toybox showcase + drawing prototype (dev-only routes);
      // screenshots/ — README gallery tooling (dev-only).
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/**/*.test-helpers.ts',
        'src/test-setup.ts',
        'src/dev/**',
        'src/screenshots/**',
      ],
      // Floors from issue 21/45. Only raise these numbers; never lower them (issue 95).
      thresholds: {
        statements: 70,
        branches: 65,
        functions: 69,
        lines: 70,
      },
    },
  },
})
