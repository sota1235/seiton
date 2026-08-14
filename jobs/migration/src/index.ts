import { migrate } from 'drizzle-orm/postgres-js/migrator'
import { db } from '@seiton/db'
import { runSeeds } from '@seiton/db/seeds'
import { getCredentialsDb } from '@seiton/credentials-db'

async function main() {
  console.log('Running @seiton/db migrations...')
  await migrate(db, { migrationsFolder: '../../packages/db/drizzle' })
  console.log('@seiton/db migrations complete.')

  console.log('Running @seiton/credentials-db migrations...')
  await migrate(getCredentialsDb(), { migrationsFolder: '../../packages/credentials-db/drizzle' })
  console.log('@seiton/credentials-db migrations complete.')

  // プリセット（シード）は冪等なのでデプロイごとに実行する。
  // staging / 本番はシード単体の実行手段を持たないため、ここが唯一の反映経路
  console.log('Running @seiton/db seeds...')
  await runSeeds()
  console.log('@seiton/db seeds complete.')

  process.exit(0)
}

main().catch((err) => {
  console.error('Migration failed:', err)
  process.exit(1)
})
