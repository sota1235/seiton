import { defineConfig, devices } from '@playwright/test'
import {
  E2E_AUTH_SECRET,
  E2E_BASE_URL,
  E2E_CREDENTIAL_ENCRYPTION_KEY,
  E2E_CREDENTIALS_DB_URL,
  E2E_DATABASE_URL,
  E2E_PORT,
} from './e2e/env'

// Playwright 管理外の Chromium を使う場合（サンドボックス環境等）にバイナリパスを指定する
const chromiumExecutablePath = process.env['E2E_CHROMIUM_PATH']

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 2 : 0,
  workers: process.env['CI'] ? 1 : undefined,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: E2E_BASE_URL,
    trace: 'on-first-retry',
    // next dev はページ初回アクセス時にコンパイルが走るため余裕を持たせる
    navigationTimeout: 60_000,
    ...(chromiumExecutablePath
      ? { launchOptions: { executablePath: chromiumExecutablePath } }
      : {}),
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: `pnpm dev --port ${E2E_PORT}`,
    url: `${E2E_BASE_URL}/api/health`,
    reuseExistingServer: !process.env['CI'],
    timeout: 180_000,
    env: {
      DATABASE_URL: E2E_DATABASE_URL,
      CREDENTIALS_DB_URL: E2E_CREDENTIALS_DB_URL,
      CREDENTIAL_ENCRYPTION_KEY: E2E_CREDENTIAL_ENCRYPTION_KEY,
      AUTH_SECRET: E2E_AUTH_SECRET,
      AUTH_TRUST_HOST: 'true',
      NEXTAUTH_URL: E2E_BASE_URL,
    },
  },
})
