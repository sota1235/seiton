import { pgTable, varchar, timestamp } from 'drizzle-orm/pg-core'
import type { UserRole } from '@seiton/shared'
import { organizations } from './organizations'

export const users = pgTable('users', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  email: varchar('email', { length: 254 }).notNull().unique(),
  name: varchar('name', { length: 100 }).notNull(),
  slackUserId: varchar('slack_user_id', { length: 50 }),
  role: varchar('role', { length: 50 }).$type<UserRole>().notNull().default('member'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
