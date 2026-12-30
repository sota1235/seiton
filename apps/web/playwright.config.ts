import { defineConfig, devices } from '@playwright/test'
import {
  E2E_AUTH_SECRET,
  E2E_BASE_URL,
  E2E_CLI_IAP_SERVICE_ACCOUNT,
  E2E_CREDENTIAL_ENCRYPTION_KEY,
  E2E_CREDENTIALS_DB_URL,
  E2E_DATABASE_URL,
  E2E_INTERNAL_API_SECRET,
  E2E_PORT,
  STORAGE_STATE_PATH,
  E2E_GCP_AGENTS_PROJECT_ID,
} from './e2e/env'

// Playwright 管理外の Chromium を使う場合（サンドボックス環境等）にバイナリパスを指定する
const chromiumExecutablePath = process.env['E2E_CHROMIUM_PATH']

// テスト対象の web サーバー。CI は事前にビルドした本番サーバー（next start）で実行する。
// next dev はページ・API の初回アクセス時のコンパイルと StrictMode による effect の二重実行で
// 応答が遅れたり前後したりし、それがタイムアウトや取得結果の競合として flaky の主因になっていた。
// ローカルは編集をすぐ反映できる next dev を既定とし、E2E_SERVER_MODE=start で CI と同じ構成にできる
// （その場合は事前に pnpm --filter @seiton/web build が必要）
const serverMode = process.env['E2E_SERVER_MODE'] ?? (process.env['CI'] ? 'start' : 'dev')
const serverCommand =
  serverMode === 'start'
    ? // keep-alive の待ち時間を Node の既定（5 秒）から延ばす。クライアント（Playwright）側の
      // アイドル接続の破棄とサーバー側の切断が同時に起きると、再利用した接続へのリクエストが
      // ECONNRESET で失敗するため、サーバー側が先に切断しないようにする
      `pnpm start --port ${E2E_PORT} --keepAliveTimeout 70000`
    : `pnpm dev --port ${E2E_PORT}`
// 画面から配る拡張の zip はリポジトリに含めないため、起動の前に作る（next start は起動時にしか public を読まない）
const webServerCommand = `pnpm --filter @seiton/extension run package:web && ${serverCommand}`

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 2 : 0,
  // fullyParallel かつ前提データを uniqueName() で一意にしているため並列実行できる。
  // ただしコア数を超えて広げると、ブラウザと web サーバーが CPU を奪い合って却って遅くなる
  // （next dev の場合は初回コンパイルも CPU を占有する）。
  // CI runner は Linux 4 コア（public リポジトリの標準 runner）。
  // CI での実測（E2E 282 件・各 4 回）: 3 workers=70〜96 秒で失敗なし / 4 workers=78〜110 秒で、うち 2 回は flaky
  workers: process.env['CI'] ? 3 : undefined,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: E2E_BASE_URL,
    // 認証済み状態を既定にする（global-setup が生成）。
    // 未認証の挙動を検証するテストのみ test.use({ storageState: ... }) で明示的に上書きする
    storageState: STORAGE_STATE_PATH,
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
    command: webServerCommand,
    url: `${E2E_BASE_URL}/api/health`,
    reuseExistingServer: !process.env['CI'],
    timeout: 180_000,
    env: {
      DATABASE_URL: E2E_DATABASE_URL,
      CREDENTIALS_DB_URL: E2E_CREDENTIALS_DB_URL,
      CREDENTIAL_ENCRYPTION_KEY: E2E_CREDENTIAL_ENCRYPTION_KEY,
      AUTH_SECRET: E2E_AUTH_SECRET,
      INTERNAL_API_SECRET: E2E_INTERNAL_API_SECRET,
      AUTH_TRUST_HOST: 'true',
      NEXTAUTH_URL: E2E_BASE_URL,
      // キーレス連携を有効にする（未設定だと方式選択でキーレスが 503 になる）
      GCP_AGENTS_PROJECT_ID: E2E_GCP_AGENTS_PROJECT_ID,
      ANTHROPIC_KEYLESS_ENABLED: 'true',
      CLI_IAP_SERVICE_ACCOUNT: E2E_CLI_IAP_SERVICE_ACCOUNT,
      // サーバ側の GCP 呼び出し（切断時の disableTenantServiceAccount 等）が実 ADC を
      // 解決しないよう、存在しないパスで即時失敗させる。page.route はブラウザ発の
      // リクエストしか遮断できず、これがないと開発者の gcloud ADC で実 IAM API を
      // 呼んだり、CI でメタデータサーバのプローブ待ちが発生したりする
      GOOGLE_APPLICATION_CREDENTIALS: '/nonexistent/e2e-no-adc.json',
    },
  },
})
