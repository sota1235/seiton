import { sql } from 'drizzle-orm'
import { pgTable, varchar, timestamp, integer, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { teams } from './teams'
import { users } from './users'

export const notes = pgTable('notes', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  title: varchar('title', { length: 200 }).notNull(),
  description: varchar('description', { length: 500 }),
  body: varchar('body', { length: 5000 }),
  category: varchar('category', { length: 50 }).notNull().default('other'),
  sensitivityLevel: varchar('sensitivity_level', { length: 50 }),
  ownerTeamId: varchar('owner_team_id', { length: 36 }).references(() => teams.id),
  rotationPeriodDays: integer('rotation_period_days'),
  referenceUrl: varchar('reference_url', { length: 2048 }),
  status: varchar('status', { length: 50 }).notNull().default('active'),
  createdBy: varchar('created_by', { length: 36 }).references(() => users.id),
  updatedBy: varchar('updated_by', { length: 36 }).references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  orgIdx: index('idx_notes_org').on(table.organizationId),
  orgStatusIdx: index('idx_notes_org_status').on(table.organizationId, table.status),
  ownerTeamIdx: index('idx_notes_owner_team').on(table.ownerTeamId),
  // タイトルの一意性は active なノート間でのみ担保する（アーカイブ後の同名再作成を許可）
  orgTitleActiveUniq: uniqueIndex('notes_org_title_active_unique')
    .on(table.organizationId, table.title)
    .where(sql`status = 'active'`),
}))
