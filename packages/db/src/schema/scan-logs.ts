import { pgTable, varchar, timestamp, integer } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { integrations } from './integrations'

export const scanLogs = pgTable('scan_logs', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  integrationId: varchar('integration_id', { length: 36 }).references(() => integrations.id),
  status: varchar('status', { length: 50 }).notNull(),
  locationsFound: integer('locations_found').notNull().default(0),
  locationsNew: integer('locations_new').notNull().default(0),
  locationsUpdated: integer('locations_updated').notNull().default(0),
  locationsDeleted: integer('locations_deleted').notNull().default(0),
  errorMessage: varchar('error_message', { length: 2000 }),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
