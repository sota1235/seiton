import { pgTable, varchar, timestamp, integer, index } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { identityLocations } from './identity-locations'
import { identitySubstances } from './identity-substances'
import { risks } from './risks'
import { users } from './users'

export const inboxItems = pgTable('inbox_items', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  type: varchar('type', { length: 50 }).notNull(),
  status: varchar('status', { length: 50 }).notNull().default('open'),
  severity: varchar('severity', { length: 50 }).notNull().default('low'),
  title: varchar('title', { length: 200 }).notNull(),
  description: varchar('description', { length: 500 }),
  locationId: varchar('location_id', { length: 36 }).references(() => identityLocations.id),
  substanceId: varchar('substance_id', { length: 36 }).references(() => identitySubstances.id),
  riskId: varchar('risk_id', { length: 36 }).references(() => risks.id),
  snoozedUntil: timestamp('snoozed_until', { withTimezone: true }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  resolvedBy: varchar('resolved_by', { length: 36 }).references(() => users.id),
  slackDmSentAt: timestamp('slack_dm_sent_at', { withTimezone: true }),
  slackDmTargetUserId: varchar('slack_dm_target_user_id', { length: 50 }),
  slackDmForwardedCount: integer('slack_dm_forwarded_count').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  orgStatusIdx: index('idx_inbox_items_org_status').on(table.organizationId, table.status),
  snoozedIdx: index('idx_inbox_items_snoozed').on(table.snoozedUntil),
}))
