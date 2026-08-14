import { pgTable, varchar, timestamp, integer, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { services } from './services'
import { identityCredentials } from './identity-credentials'

// Chrome 拡張同期の外部 ID マッピング。
// SaaS 側のキー ID (source, external_id) と identity_credentials を対応付け、
// 再同期の冪等性を担保する。identifier_hint はヒューリスティックにしかならないため
// 重複排除の正本はこのテーブル。
export const credentialSyncRecords = pgTable('credential_sync_records', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  serviceId: varchar('service_id', { length: 36 }).notNull().references(() => services.id),
  credentialId: varchar('credential_id', { length: 36 }).notNull().references(() => identityCredentials.id, { onDelete: 'cascade' }),
  // アダプタ ID（例: 'notion'）。拡張側 SiteAdapter.id と一致させる
  source: varchar('source', { length: 50 }).notNull(),
  // SaaS 側でキーを一意に識別する ID（例: Notion インテグレーションの UUID）
  externalId: varchar('external_id', { length: 200 }).notNull(),
  displayName: varchar('display_name', { length: 200 }),
  adapterVersion: integer('adapter_version').notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
  // 全件スキャンに含まれなくなった時刻。自動 revoke はせず人のレビューに委ねる
  disappearedAt: timestamp('disappeared_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  externalIdUnique: uniqueIndex('uq_credential_sync_records_external').on(
    table.organizationId, table.serviceId, table.source, table.externalId,
  ),
  credentialIdx: index('idx_credential_sync_records_credential').on(table.credentialId),
}))
