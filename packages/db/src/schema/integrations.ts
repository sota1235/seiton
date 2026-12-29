import { sql } from 'drizzle-orm'
import { pgTable, varchar, timestamp, jsonb, integer, uniqueIndex } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'

export const integrations = pgTable('integrations', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  type: varchar('type', { length: 50 }).notNull(),
  status: varchar('status', { length: 50 }).notNull().default('active'),
  displayName: varchar('display_name', { length: 200 }).notNull(),
  config: jsonb('config').notNull(),
  lastScannedAt: timestamp('last_scanned_at', { withTimezone: true }),
  errorCount: integer('error_count').notNull().default(0),
  lastError: varchar('last_error', { length: 2000 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  // Issue 用の接続は 1 組織に 1 つ。切断済みの行は接続履歴として残るため除く
  activeGitHubIssuesUniq: uniqueIndex('integrations_active_github_issues_unique')
    .on(table.organizationId)
    .where(sql`${table.type} = 'github_issues' AND ${table.status} <> 'disconnected'`),
}))
