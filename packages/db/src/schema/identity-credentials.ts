import { pgTable, varchar, timestamp, integer } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { users } from './users'
import { teams } from './teams'

export const identityCredentials = pgTable('identity_credentials', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  serviceName: varchar('service_name', { length: 200 }).notNull(),
  keyType: varchar('key_type', { length: 50 }).notNull(),
  purpose: varchar('purpose', { length: 500 }),
  permissions: varchar('permissions', { length: 2000 }),
  sensitivityLevel: varchar('sensitivity_level', { length: 50 }).notNull().default('medium'),
  ownerUserId: varchar('owner_user_id', { length: 36 }).references(() => users.id),
  ownerTeamId: varchar('owner_team_id', { length: 36 }).references(() => teams.id),
  identifierHint: varchar('identifier_hint', { length: 50 }),
  lastRotatedAt: timestamp('last_rotated_at', { withTimezone: true }),
  rotationPeriodDays: integer('rotation_period_days'),
  status: varchar('status', { length: 50 }).notNull().default('active'),
  enrichedBy: varchar('enriched_by', { length: 36 }).references(() => users.id),
  enrichedAt: timestamp('enriched_at', { withTimezone: true }),
  enrichmentSource: varchar('enrichment_source', { length: 50 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
