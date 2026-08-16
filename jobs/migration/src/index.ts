import { migrate } from 'drizzle-orm/postgres-js/migrator'
import { db } from '@seiton/db'
import { runSeeds } from '@seiton/db/seeds'
import { getCredentialsDb } from '@seiton/credentials-db'
import { backfillManagedInventory } from './backfill-managed-inventory'

async function main() {
  console.log('Running @seiton/db migrations...')
  await migrate(db, { migrationsFolder: '../../packages/db/drizzle' })
  console.log('@seiton/db migrations complete.')

  console.log('Running @seiton/credentials-db migrations...')
  await migrate(getCredentialsDb(), { migrationsFolder: '../../packages/credentials-db/drizzle' })
  console.log('@seiton/credentials-db migrations complete.')

  // プリセット（シード）は冪等なのでデプロイごとに実行する。
  // staging / 本番はシード単体の実行手段を持たないため、ここが唯一の反映経路
  // （開始・完了ログは runSeeds 自身が [seed] プレフィックスで出す）
  await runSeeds()

  // 既存インテグレーションのセルフインベントリ（管理レコード）バックフィル。
  // 冪等なのでデプロイごとに実行してよい。ベストエフォートであり、
  // 失敗してもマイグレーション・デプロイはブロックしない（次回デプロイで再試行される）
  try {
    await backfillManagedInventory()
  } catch (err) {
    console.error('[backfill-managed-inventory] バックフィルに失敗しました（デプロイは続行します）', err)
  }

  process.exit(0)
}

main().catch((err) => {
  console.error('Migration job failed:', err)
  process.exit(1)
})
