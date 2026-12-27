import { pgTable, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import type { ApiTokenScope } from '@seiton/shared'
import { organizations } from './organizations'
import { users } from './users'

/**
 * API トークン（docs/specs/spec-cli.md §7.1）。値は保存せず、SHA-256 ハッシュと末尾 4 文字だけを持つ。
 * 失効しても行は消さない（監査ログの api_token_id からトークン名を引くため）
 */
export const apiTokens = pgTable('api_tokens', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  userId: varchar('user_id', { length: 36 }).notNull().references(() => users.id),
  name: varchar('name', { length: 100 }).notNull(),
  // SHA-256 の hex（64 文字）
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  identifierHint: varchar('identifier_hint', { length: 50 }).notNull(),
  scope: varchar('scope', { length: 50 }).$type<ApiTokenScope>().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  tokenHashUniq: uniqueIndex('api_tokens_token_hash_unique').on(table.tokenHash),
  orgUserIdx: index('idx_api_tokens_org_user').on(table.organizationId, table.userId),
}))
