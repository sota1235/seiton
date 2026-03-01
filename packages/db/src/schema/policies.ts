import { pgTable, varchar, timestamp, boolean, jsonb } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { users } from './users'

export const policies = pgTable('policies', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  name: varchar('name', { length: 200 }).notNull(),
  description: varchar('description', { length: 500 }),
  type: varchar('type', { length: 50 }).notNull(),
  enabled: boolean('enabled').notNull().default(true),
  severity: varchar('severity', { length: 50 }).notNull(),
  condition: jsonb('condition').notNull(),
  createdBy: varchar('created_by', { length: 36 }).references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
