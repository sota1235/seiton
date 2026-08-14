import { seedServicePresets } from './service-presets'

/**
 * 全シードを実行する（冪等）。
 *
 * `pnpm db:seed`（cli.ts）に加えて migration job からもマイグレーション後に
 * 呼び出される。staging / 本番はシード単体を実行する手段を持たないため、
 * プリセット追加はデプロイ時にここを経由して反映される。
 */
export async function runSeeds(): Promise<void> {
  console.log('[seed] Starting seed...')
  await seedServicePresets()
  console.log('[seed] Done.')
}
