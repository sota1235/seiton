import { pgTable, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { users } from './users'

export const noteTemplates = pgTable('note_templates', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  name: varchar('name', { length: 100 }).notNull(),
  body: varchar('body', { length: 5000 }).notNull(),
  createdBy: varchar('created_by', { length: 36 }).references(() => users.id),
  updatedBy: varchar('updated_by', { length: 36 }).references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  orgIdx: index('idx_note_templates_org').on(table.organizationId),
  orgNameUniq: uniqueIndex('note_templates_org_name_unique').on(table.organizationId, table.name),
}))
