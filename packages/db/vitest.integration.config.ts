import { defineConfig } from 'vitest/config'

/**
 * 実 PostgreSQL を使う統合テスト用の設定（pnpm test:integration）。
 * 事前にマイグレーションとシード（サービスプリセット）を適用しておくこと:
 *   docker compose up -d && pnpm db:migrate && pnpm db:seed
 * CI では .github/workflows/ci.yml の E2E Test ジョブ内のステップとして実行される。
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.integration.test.ts'],
    // 同一 DB を共有するためファイル間は直列で実行する
    fileParallelism: false,
    env: {
      DATABASE_URL:
        process.env['DATABASE_URL'] ?? 'postgresql://postgres:postgres@localhost:5432/seiton_dev',
    },
    testTimeout: 30_000,
  },
})
