import { defineConfig, devices } from '@playwright/test'

/**
 * デモモード（docs/specs/spec-demo.md）の E2E。ログインの有無とサーバーの環境変数が通常の E2E と違うため分ける。
 *
 * 実行前に、空の DB へマイグレーションとデモデータを入れておくこと（docs/guides/demo.md）。
 * E2E_DEMO_BASE_URL を渡すと、起動済みのサーバー（デモのイメージなど）に対して実行する
 */
const externalBaseUrl = process.env['E2E_DEMO_BASE_URL']
const port = Number(process.env['E2E_DEMO_PORT'] ?? 3101)
const baseURL = externalBaseUrl ?? `http://localhost:${port}`
const chromiumExecutablePath = process.env['E2E_CHROMIUM_PATH']
const serverMode = process.env['E2E_SERVER_MODE'] ?? (process.env['CI'] ? 'start' : 'dev')

export default defineConfig({
  testDir: './e2e-demo',
  // 通常の E2E の結果を上書きしないよう、出力先を分ける（CI は playwright-report/ をまとめて保存する）
  outputDir: './test-results/demo',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 2 : 0,
  workers: process.env['CI'] ? 2 : undefined,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/demo' }]] : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
    navigationTimeout: 60_000,
    ...(chromiumExecutablePath ? { launchOptions: { executablePath: chromiumExecutablePath } } : {}),
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  ...(externalBaseUrl
    ? {}
    : {
        webServer: {
          command: `pnpm ${serverMode === 'start' ? 'start' : 'dev'} --port ${port}`,
          url: `${baseURL}/api/health`,
          reuseExistingServer: false,
          timeout: 180_000,
          env: {
            DEMO_MODE: 'true',
            DATABASE_URL:
              process.env['E2E_DEMO_DATABASE_URL'] ?? 'postgresql://postgres:postgres@127.0.0.1:5432/seiton_demo',
            CREDENTIALS_DB_URL:
              process.env['E2E_DEMO_CREDENTIALS_DB_URL'] ??
              'postgresql://postgres:postgres@127.0.0.1:5432/seiton_demo_credentials',
            // デモモードでは使わないが、Auth.js の初期化に要る
            AUTH_SECRET: 'e2e-only-auth-secret-0000000000000000',
            AUTH_TRUST_HOST: 'true',
            // 手元の環境変数や .env に値があると、デモモードの起動時の確認で止まるため空にする
            SLACK_BOT_TOKEN: '',
            GITHUB_APP_PRIVATE_KEY: '',
            GCP_AGENTS_PROJECT_ID: '',
            CREDENTIAL_ENCRYPTION_KEY: '',
            INTERNAL_API_SECRET: '',
            GOOGLE_CLIENT_SECRET: '',
          },
        },
      }),
})
