import { pgTable, text, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'

export const teams = pgTable('teams', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id),
  name: varchar('name', { length: 50 }).notNull(),
  description: varchar('description', { length: 500 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  orgIdx: index('idx_teams_org').on(table.organizationId),
  orgNameUniq: uniqueIndex('teams_org_name_unique').on(table.organizationId, table.name),
}))
