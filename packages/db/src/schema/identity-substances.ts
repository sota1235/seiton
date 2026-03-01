import { pgTable, text, timestamp, integer } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { users } from './users'
import { teams } from './teams'

export const identitySubstances = pgTable('identity_substances', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id),
  serviceName: text('service_name').notNull(),
  keyType: text('key_type').notNull(),
  purpose: text('purpose'),
  permissions: text('permissions'),
  sensitivityLevel: text('sensitivity_level').notNull().default('medium'),
  ownerUserId: text('owner_user_id').references(() => users.id),
  ownerTeamName: text('owner_team_name'),
  ownerTeamId: text('owner_team_id').references(() => teams.id),
  identifierHint: text('identifier_hint'),
  lastRotatedAt: timestamp('last_rotated_at', { withTimezone: true }),
  rotationPeriodDays: integer('rotation_period_days'),
  status: text('status').notNull().default('active'),
  enrichedBy: text('enriched_by').references(() => users.id),
  enrichedAt: timestamp('enriched_at', { withTimezone: true }),
  enrichmentSource: text('enrichment_source'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
