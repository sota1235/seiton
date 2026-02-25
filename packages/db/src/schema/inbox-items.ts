import { pgTable, text, timestamp, integer, index } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { identityLocations } from './identity-locations'
import { identitySubstances } from './identity-substances'
import { risks } from './risks'
import { users } from './users'

export const inboxItems = pgTable('inbox_items', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id),
  type: text('type').notNull(),
  status: text('status').notNull().default('open'),
  severity: text('severity').notNull().default('low'),
  title: text('title').notNull(),
  description: text('description'),
  locationId: text('location_id').references(() => identityLocations.id),
  substanceId: text('substance_id').references(() => identitySubstances.id),
  riskId: text('risk_id').references(() => risks.id),
  snoozedUntil: timestamp('snoozed_until', { withTimezone: true }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  resolvedBy: text('resolved_by').references(() => users.id),
  slackDmSentAt: timestamp('slack_dm_sent_at', { withTimezone: true }),
  slackDmTargetUserId: text('slack_dm_target_user_id'),
  slackDmForwardedCount: integer('slack_dm_forwarded_count').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  orgStatusIdx: index('idx_inbox_items_org_status').on(table.organizationId, table.status),
  snoozedIdx: index('idx_inbox_items_snoozed').on(table.snoozedUntil),
}))
