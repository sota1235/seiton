import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import {
  CREDENTIALS_DB_POOL_MAX_DEFAULT,
  buildPostgresPoolOptions,
} from '@seiton/shared/database-pool'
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
  // プール上限とアイドル接続の返却を必ず設定する（@seiton/shared/database-pool 参照）
  const client = postgres(connectionString, {
    ...buildPostgresPoolOptions(
      process.env['CREDENTIALS_DB_POOL_MAX'],
      CREDENTIALS_DB_POOL_MAX_DEFAULT,
    ),
    ...(socketPath ? { host: socketPath } : {}),
  })
  db = drizzle(client, { schema })
  return db
}
