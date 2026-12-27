import { pgTable, varchar, integer, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import type { ApiTokenScope } from '@seiton/shared'
import { organizations } from './organizations'
import { users } from './users'

/**
 * CLI のブラウザログインで、承認画面から CLI に渡す一度きりのコード（docs/specs/spec-cli.md §5.4）。
 * コードはハッシュのみ保存する。API トークンは承認時ではなく、コードの交換時に作成する
 */
export const cliAuthCodes = pgTable('cli_auth_codes', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  userId: varchar('user_id', { length: 36 }).notNull().references(() => users.id),
  // SHA-256 の hex（64 文字）
  codeHash: varchar('code_hash', { length: 64 }).notNull(),
  // PKCE（S256）の code_challenge。SHA-256 の base64url（43 文字）
  codeChallenge: varchar('code_challenge', { length: 43 }).notNull(),
  // 承認された API トークンの内容
  tokenName: varchar('token_name', { length: 100 }).notNull(),
  tokenScope: varchar('token_scope', { length: 50 }).$type<ApiTokenScope>().notNull(),
  tokenExpiresInDays: integer('token_expires_in_days').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  codeHashUniq: uniqueIndex('cli_auth_codes_code_hash_unique').on(table.codeHash),
  orgUserIdx: index('idx_cli_auth_codes_org_user').on(table.organizationId, table.userId),
}))
