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

  // Cloud SQL の Unix ソケット接続時に使用。postgres パッケージは接続文字列内の
  // unix socket パス（例: /cloudsql/project:region:instance）を正しく解釈できないため、
  // host オプションとして別途渡す必要がある
  const socketPath = process.env['INSTANCE_UNIX_SOCKET']
  const client = postgres(connectionString, socketPath ? { host: socketPath } : {})
  db = drizzle(client, { schema })
  return db
}
