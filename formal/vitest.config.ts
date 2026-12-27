import { defineConfig } from 'vitest/config'

// Lean が要るため pnpm test には含めず、pnpm test:formal で実行する
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.formal.test.ts'],
    testTimeout: 60_000,
  },
})
