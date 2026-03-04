import { pgTable, varchar, timestamp, jsonb, integer } from 'drizzle-orm/pg-core'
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
})
