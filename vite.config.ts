import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { sandboxRunner } from './plugins/sandboxRunner.ts'

export default defineConfig({
  plugins: [react(), tailwindcss(), sandboxRunner()],
  test: {
    // Playwright files are *.spec.ts, so Vitest never picks them up.
    include: ['tests/**/*.test.ts', 'src/**/*.test.{ts,tsx}'],
  },
})
