import { pgTable, text, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { identityLocations } from './identity-locations'
import { identitySubstances } from './identity-substances'
import { policies } from './policies'
import { users } from './users'

export const risks = pgTable('risks', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id),
  locationId: text('location_id').references(() => identityLocations.id),
  substanceId: text('substance_id').references(() => identitySubstances.id),
  policyId: text('policy_id').notNull().references(() => policies.id),
  severity: text('severity').notNull(),
  status: text('status').notNull().default('open'),
  detectedAt: timestamp('detected_at', { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  resolvedBy: text('resolved_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  orgStatusIdx: index('idx_risks_org_status').on(table.organizationId, table.status),
  locationPolicyUniq: uniqueIndex('risks_location_policy_unique')
    .on(table.locationId, table.policyId),
}))
