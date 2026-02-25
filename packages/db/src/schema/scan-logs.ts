import { pgTable, text, timestamp, integer } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { integrations } from './integrations'

export const scanLogs = pgTable('scan_logs', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id),
  integrationId: text('integration_id').references(() => integrations.id),
  status: text('status').notNull(),
  locationsFound: integer('locations_found').notNull().default(0),
  locationsNew: integer('locations_new').notNull().default(0),
  locationsUpdated: integer('locations_updated').notNull().default(0),
  locationsDeleted: integer('locations_deleted').notNull().default(0),
  errorMessage: text('error_message'),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
