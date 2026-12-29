import { pgTable, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import type { ApiTokenRevokedReason, ApiTokenScope } from '@seiton/shared'
import { organizations } from './organizations'
import { users } from './users'

/**
 * API トークン（docs/specs/spec-cli.md §7.1）。値は保存せず、SHA-256 ハッシュと末尾 4 文字だけを持つ。
 * CLI のブラウザログイン（§5.6）も、1 件を 1 行で表す。更新してもトークンの値が変わるだけで行は変わらないため、
 * 失効はアクセストークンとリフレッシュトークンの両方に効く。
 * 失効しても行は消さない（監査ログの api_token_id からトークン名を引くため）
 */
export const apiTokens = pgTable('api_tokens', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  userId: varchar('user_id', { length: 36 }).notNull().references(() => users.id),
  name: varchar('name', { length: 100 }).notNull(),
  // SHA-256 の hex（64 文字）。CLI のログインでは、今のアクセストークンのもの
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  identifierHint: varchar('identifier_hint', { length: 50 }).notNull(),
  scope: varchar('scope', { length: 50 }).$type<ApiTokenScope>().notNull(),
  // CLI のログインでは、使わないまま過ぎると使えなくなる日時。更新のたびに max_expires_at まで延びる
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  // 自動で失効したときだけ、その理由を入れる
  revokedReason: varchar('revoked_reason', { length: 50 }).$type<ApiTokenRevokedReason>(),
  // ここから refresh_attempt_hash までは CLI のログインだけが持つ（画面で発行した API トークンでは NULL）
  accessExpiresAt: timestamp('access_expires_at', { withTimezone: true }),
  maxExpiresAt: timestamp('max_expires_at', { withTimezone: true }),
  // リフレッシュトークンの、ログイン中ずっと変わらない部分と、更新のたびに変わる部分の SHA-256
  refreshFamilyHash: varchar('refresh_family_hash', { length: 64 }),
  refreshSecretHash: varchar('refresh_secret_hash', { length: 64 }),
  previousRefreshSecretHash: varchar('previous_refresh_secret_hash', { length: 64 }),
  // 1 つ前の値から今の値を導き直すための乱数。今のアクセストークンが初めて使われたら消し、やり直しをできなくする
  refreshSalt: varchar('refresh_salt', { length: 43 }),
  // 最後の更新で CLI が送った試行 ID の SHA-256。同じ試行のやり直しと、ほかの人による使い回しを見分ける
  refreshAttemptHash: varchar('refresh_attempt_hash', { length: 64 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  tokenHashUniq: uniqueIndex('api_tokens_token_hash_unique').on(table.tokenHash),
  refreshFamilyHashUniq: uniqueIndex('api_tokens_refresh_family_hash_unique').on(table.refreshFamilyHash),
  orgUserIdx: index('idx_api_tokens_org_user').on(table.organizationId, table.userId),
}))
