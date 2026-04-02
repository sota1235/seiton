import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema/index'

let db: ReturnType<typeof drizzle<typeof schema>> | null = null

export function getCredentialsDb() {
  if (db) return db

  const connectionString = process.env['CREDENTIALS_DB_URL']
  if (!connectionString) {
    throw new Error('CREDENTIALS_DB_URL is not set')
  }

  const client = postgres(connectionString)
  db = drizzle(client, { schema })
  return db
}
