import { pgTable, varchar, timestamp, integer, jsonb, index } from 'drizzle-orm/pg-core'
import type { ScanSummaryItem } from '@seiton/shared'
import { organizations } from './organizations'
import { integrations } from './integrations'
import { users } from './users'

export const scanLogs = pgTable('scan_logs', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  integrationId: varchar('integration_id', { length: 36 }).references(() => integrations.id),
  // 'queued' | 'running' | 'success' | 'partial' | 'failed' | 'interrupted'
  // （docs/specs/spec-scan-logs.md。queued はジョブキュー投入済み・実行前: docs/specs/spec-scan-async-execution.md）
  status: varchar('status', { length: 50 }).notNull(),
  // 'manual' | 'scheduled'（NULL = 記録開始前の旧データ）
  trigger: varchar('trigger', { length: 50 }),
  // 手動実行したユーザー。scheduled 実行は NULL
  triggeredBy: varchar('triggered_by', { length: 36 }).references(() => users.id),
  locationsFound: integer('locations_found').notNull().default(0),
  locationsNew: integer('locations_new').notNull().default(0),
  locationsUpdated: integer('locations_updated').notNull().default(0),
  locationsDeleted: integer('locations_deleted').notNull().default(0),
  // リソース種別ごとの内訳（NULL = 記録開始前の旧データ）
  summary: jsonb('summary').$type<ScanSummaryItem[]>(),
  errorMessage: varchar('error_message', { length: 2000 }),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  // 履歴一覧（started_at DESC, id DESC のキーセットページネーション）用
  orgIntegrationStartedIdx: index('idx_scan_logs_org_integration_started')
    .on(table.organizationId, table.integrationId, table.startedAt.desc(), table.id.desc()),
}))
