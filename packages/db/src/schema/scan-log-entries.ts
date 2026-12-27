import { pgTable, varchar, timestamp, integer, jsonb, index } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { scanLogs } from './scan-logs'

/**
 * スキャン 1 回の中で起きた警告・エラー・主要イベントの明細（docs/specs/spec-scan-logs.md）。
 * console にしか出ていなかった部分失敗の内訳を UI から確認できるようにする。
 */
export const scanLogEntries = pgTable('scan_log_entries', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  scanLogId: varchar('scan_log_id', { length: 36 }).notNull()
    .references(() => scanLogs.id, { onDelete: 'cascade' }),
  // スキャン内の発生順
  sequence: integer('sequence').notNull(),
  // 'info' | 'warn' | 'error'
  level: varchar('level', { length: 50 }).notNull(),
  // 秘密情報（キー本体等）を含めないこと
  message: varchar('message', { length: 2000 }).notNull(),
  // 構造化情報（projectId / repo / api 等）
  context: jsonb('context'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  logIdx: index('idx_scan_log_entries_log').on(table.scanLogId, table.sequence),
}))
