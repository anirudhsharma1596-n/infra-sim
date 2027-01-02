import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import { reactRefresh } from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default defineConfig([
  globalIgnores(['dist', 'coverage', 'test-results', 'playwright-report']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },
  {
    files: ['src/**/*.tsx'],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite()],
    languageOptions: { globals: globals.browser },
  },
  {
    // The engine is pure TypeScript: no UI imports, and repeatable for a given seed.
    files: ['src/engine/**/*.ts', 'src/dsa/engine/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(react|react-dom|zustand|@xyflow)(/|$)',
              message: 'src/engine must not import UI libraries.',
            },
            {
              regex: '(^|/)(ui|store|sandbox)(/|$)',
              message: 'src/engine must not import app code from ui, store or sandbox.',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use createRng(seed) from engine/rng.' },
        { object: 'Date', property: 'now', message: 'The engine takes time as an input.' },
      ],
    },
  },
])
