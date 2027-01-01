import type { LocationArchivedReason } from '@seiton/shared'
import { sql } from 'drizzle-orm'
import { pgTable, varchar, timestamp, jsonb, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { integrations } from './integrations'
import { services } from './services'
import { locationTypes } from './location-types'
import { teams } from './teams'

export const identityLocations = pgTable('identity_locations', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  // 手動 Location はインテグレーションに紐づかないため NULL（Manual インテグレーションは廃止）
  integrationId: varchar('integration_id', { length: 36 }).references(() => integrations.id),
  // セットされている場合、この行は「当該インテグレーションの認証情報が seiton に格納されている」
  // ことを表すシステム管理レコード。integration_id（スキャナの検出元）とは意味が異なる
  managedIntegrationId: varchar('managed_integration_id', { length: 36 }).references(() => integrations.id),
  serviceId: varchar('service_id', { length: 36 }).notNull().references(() => services.id),
  typeId: varchar('type_id', { length: 36 }).notNull().references(() => locationTypes.id),
  // 人が付ける任意の表示名。未設定なら画面では identifier を代わりに出す。
  // スキャナが書き込むのは 1Password だけで、人が付けた名前は上書きしない（spec-integration-1password.md §5.5）
  name: varchar('name', { length: 200 }),
  identifier: varchar('identifier', { length: 500 }).notNull(),
  path: varchar('path', { length: 2048 }).notNull(),
  // 外部サービス側の設定ページ URL。スキャナがタイプと path から組み立てる（手動 Location は NULL）
  configUrl: varchar('config_url', { length: 2048 }),
  rawMetadata: jsonb('raw_metadata'),
  setterEmail: varchar('setter_email', { length: 254 }),
  // 接続先のラベルから決めたオーナーチーム。書き手はスキャナのみ（ADR 031）
  ownerTeamId: varchar('owner_team_id', { length: 36 }).references(() => teams.id),
  note: varchar('note', { length: 5000 }),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  // スキャナがアーカイブした理由（shared の LOCATION_ARCHIVED_REASONS）。案内を変える必要がなければ NULL
  archivedReason: varchar('archived_reason', { length: 50 }).$type<LocationArchivedReason>(),
  firstDetectedAt: timestamp('first_detected_at', { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  orgIdx: index('idx_identity_locations_org').on(table.organizationId),
  integrationIdx: index('idx_identity_locations_integration').on(table.integrationId),
  serviceIdx: index('idx_identity_locations_service').on(table.serviceId),
  typeIdx: index('idx_identity_locations_type').on(table.typeId),
  ownerTeamIdx: index('idx_identity_locations_owner_team').on(table.ownerTeamId),
  archivedIdx: index('idx_identity_locations_archived').on(table.archivedAt),
  // スキャナ由来（integration_id あり）の一意性
  integrationTypeIdentifierUniq: uniqueIndex('identity_locations_integration_type_identifier_unique')
    .on(table.integrationId, table.typeId, table.identifier),
  // 手動 Location（integration_id なし・システム管理でない）の一意性はサービス単位で担保する。
  // soft-delete 済みの行は UI に表示されずユーザーが解消できないため対象外
  manualServiceIdentifierUniq: uniqueIndex('identity_locations_manual_service_identifier_unique')
    .on(table.organizationId, table.serviceId, table.identifier)
    .where(sql`integration_id IS NULL AND archived_at IS NULL AND managed_integration_id IS NULL`),
  // 1 インテグレーションにつき管理 Location は 1 行
  managedIntegrationUniq: uniqueIndex('identity_locations_managed_integration_unique')
    .on(table.managedIntegrationId),
}))
