import { pgTable, text, timestamp, jsonb, integer } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'

export const integrations = pgTable('integrations', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id),
  type: text('type').notNull(),
  status: text('status').notNull().default('active'),
  displayName: text('display_name').notNull(),
  config: jsonb('config').notNull(),
  lastScannedAt: timestamp('last_scanned_at', { withTimezone: true }),
  errorCount: integer('error_count').notNull().default(0),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
