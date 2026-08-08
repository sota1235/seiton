import { migrate } from 'drizzle-orm/postgres-js/migrator'
import { db } from '@seiton/db'
import { getCredentialsDb } from '@seiton/credentials-db'

async function main() {
  console.log('Running @seiton/db migrations...')
  await migrate(db, { migrationsFolder: '../../packages/db/drizzle' })
  console.log('@seiton/db migrations complete.')

  console.log('Running @seiton/credentials-db migrations...')
  await migrate(getCredentialsDb(), { migrationsFolder: '../../packages/credentials-db/drizzle' })
  console.log('@seiton/credentials-db migrations complete.')

  process.exit(0)
}

main().catch((err) => {
  console.error('Migration failed:', err)
  process.exit(1)
})
