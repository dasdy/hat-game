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
      reporter: [['text', { skipFull: false }], 'text-summary'],
      include: ['src/**/*.{ts,tsx}'],
      // Non-production dirs excluded from coverage metrics (issue 30, 45):
      // toybox/ — design showcase + ui primitives (primitives are imported by game views);
      // demos/ — drawing UX prototype; screenshots/ — README gallery tooling (dev-only).
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/test-setup.ts',
        'src/demos/**',
        'src/toybox/**',
        'src/screenshots/**',
      ],
      // Baseline floors from issue 21/45 — fail CI if coverage drops materially.
      thresholds: {
        statements: 70,
        branches: 65,
        functions: 69,
        lines: 70,
      },
    },
  },
})
