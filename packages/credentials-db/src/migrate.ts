import { config } from 'dotenv'
config({ path: '../../.env' })

import { migrate } from 'drizzle-orm/postgres-js/migrator'
import { getCredentialsDb } from './db'

async function main() {
  console.log('Running credentials DB migrations...')
  await migrate(getCredentialsDb(), { migrationsFolder: './drizzle' })
  console.log('Credentials DB migrations complete.')
  process.exit(0)
}

main().catch((err) => {
  console.error('Migration failed:', err)
  process.exit(1)
})
