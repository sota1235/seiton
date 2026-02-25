import { pgTable, text, timestamp, jsonb, index } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id),
  actorType: text('actor_type').notNull(),
  actorId: text('actor_id'),
  action: text('action').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id').notNull(),
  before: jsonb('before'),
  after: jsonb('after'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  resourceIdx: index('idx_audit_logs_resource').on(table.resourceType, table.resourceId),
  orgCreatedAtIdx: index('idx_audit_logs_org').on(table.organizationId, table.createdAt),
}))
