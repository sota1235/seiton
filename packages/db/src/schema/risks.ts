import { pgTable, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { identityLocations } from './identity-locations'
import { identitySubstances } from './identity-substances'
import { policies } from './policies'
import { users } from './users'

export const risks = pgTable('risks', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  locationId: varchar('location_id', { length: 36 }).references(() => identityLocations.id),
  substanceId: varchar('substance_id', { length: 36 }).references(() => identitySubstances.id),
  policyId: varchar('policy_id', { length: 36 }).notNull().references(() => policies.id),
  severity: varchar('severity', { length: 50 }).notNull(),
  status: varchar('status', { length: 50 }).notNull().default('open'),
  detectedAt: timestamp('detected_at', { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  resolvedBy: varchar('resolved_by', { length: 36 }).references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  orgStatusIdx: index('idx_risks_org_status').on(table.organizationId, table.status),
  locationPolicyUniq: uniqueIndex('risks_location_policy_unique')
    .on(table.locationId, table.policyId),
}))
