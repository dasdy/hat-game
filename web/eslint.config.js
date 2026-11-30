import js from '@eslint/js'
import eslintConfigPrettier from 'eslint-config-prettier'
import globals from 'globals'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

const typeChecked = [
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  reactHooks.configs.flat.recommended,
]

const parserOptions = {
  projectService: true,
  tsconfigRootDir: import.meta.dirname,
}

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      '**/*.{test,spec}.{ts,tsx}',
      '**/*.test-helpers.ts',
      'src/test-setup.ts',
    ],
    extends: [
      ...typeChecked,
      reactRefresh.configs.vite,
      jsxA11y.flatConfigs.recommended,
      eslintConfigPrettier,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions,
    },
  },
  {
    // Toybox screens render stage-level views and choose layouts only through GameView fixtures,
    // so a shipped layout change shows up there with no Toybox edit (see dev/toybox/screens.tsx).
    files: ['src/dev/toybox/**/*.{ts,tsx}'],
    ignores: ['**/*.{test,spec}.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex:
                '/(game|ui)/(?!(SplashView|LobbyView|SubmissionView|PlayView|FinishedView|ConnectionBanner)$)',
              allowTypeImports: true,
              message:
                'Toybox screens render stage-level views (SplashView, LobbyView, SubmissionView, PlayView, FinishedView, ConnectionBanner) and choose layouts through GameView fixtures, so shipped layout changes apply automatically. Add a fixture instead of importing a sub-component.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'vite.config.ts',
      'vitest.config.ts',
      'playwright.config.ts',
      'playwright.screenshots.config.ts',
    ],
    extends: [...typeChecked, eslintConfigPrettier],
    languageOptions: {
      globals: globals.node,
      parserOptions,
    },
  },
  {
    files: ['e2e/**/*.ts', 'screenshots/**/*.ts'],
    extends: [...typeChecked, eslintConfigPrettier],
    languageOptions: {
      globals: globals.node,
      parserOptions,
    },
  },
  {
    files: ['eslint.config.js'],
    extends: [js.configs.recommended, eslintConfigPrettier],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: [
      '**/*.{test,spec}.{ts,tsx}',
      '**/*.test-helpers.ts',
      'src/test-setup.ts',
    ],
    ignores: ['e2e/**', 'screenshots/**'],
    extends: [...typeChecked, reactRefresh.configs.vite, eslintConfigPrettier],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.vitest,
      },
      parserOptions,
    },
  },
])
