import { pgTable, text, timestamp, boolean, jsonb } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { users } from './users'

export const policies = pgTable('policies', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id),
  name: text('name').notNull(),
  description: text('description'),
  type: text('type').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  severity: text('severity').notNull(),
  condition: jsonb('condition').notNull(),
  createdBy: text('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
