import { pgTable, varchar, timestamp, integer, index, uniqueIndex, jsonb } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { users } from './users'
import { teams } from './teams'
import { services } from './services'
import { credentialKeyTypes } from './credential-key-types'
import { integrations } from './integrations'

export const identityCredentials = pgTable('identity_credentials', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  serviceId: varchar('service_id', { length: 36 }).notNull().references(() => services.id),
  keyTypeId: varchar('key_type_id', { length: 36 }).notNull().references(() => credentialKeyTypes.id),
  purpose: varchar('purpose', { length: 500 }),
  permissions: jsonb('permissions'),
  sensitivityLevel: varchar('sensitivity_level', { length: 50 }).notNull().default('medium'),
  ownerUserId: varchar('owner_user_id', { length: 36 }).references(() => users.id),
  ownerTeamId: varchar('owner_team_id', { length: 36 }).references(() => teams.id),
  identifierHint: varchar('identifier_hint', { length: 50 }),
  configUrl: varchar('config_url', { length: 2048 }),
  lastRotatedAt: timestamp('last_rotated_at', { withTimezone: true }),
  // 最後に使われた日時。スキャナが取得できた場合のみ入る（手動入力の Credential では null）。
  // 「作られてから一度も使われていない」「長期間使われていない」鍵の判別に使う
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  rotationPeriodDays: integer('rotation_period_days'),
  status: varchar('status', { length: 50 }).notNull().default('active'),
  // セットされている場合、この行は当該インテグレーションの認証情報を表すシステム管理レコード
  // （spec-integration-credential-self-management.md）。接続中はライフサイクル操作をロックする
  managedIntegrationId: varchar('managed_integration_id', { length: 36 }).references(() => integrations.id),
  enrichedBy: varchar('enriched_by', { length: 36 }).references(() => users.id),
  enrichedAt: timestamp('enriched_at', { withTimezone: true }),
  enrichmentSource: varchar('enrichment_source', { length: 50 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  serviceIdx: index('idx_identity_credentials_service').on(table.serviceId),
  keyTypeIdx: index('idx_identity_credentials_key_type').on(table.keyTypeId),
  // 1 インテグレーションにつき管理 Credential は 1 行
  managedIntegrationUniq: uniqueIndex('identity_credentials_managed_integration_unique')
    .on(table.managedIntegrationId),
}))
