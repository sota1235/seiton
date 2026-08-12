import { pgTable, varchar, timestamp, integer, index, jsonb } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { users } from './users'
import { teams } from './teams'
import { credentialServices } from './credential-services'
import { credentialKeyTypes } from './credential-key-types'

export const identityCredentials = pgTable('identity_credentials', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  serviceId: varchar('service_id', { length: 36 }).notNull().references(() => credentialServices.id),
  keyTypeId: varchar('key_type_id', { length: 36 }).notNull().references(() => credentialKeyTypes.id),
  purpose: varchar('purpose', { length: 500 }),
  permissions: jsonb('permissions'),
  // NULL = 未設定。所属ノートの値にフォールバックする（docs/spec-note.md §5）
  sensitivityLevel: varchar('sensitivity_level', { length: 50 }),
  ownerUserId: varchar('owner_user_id', { length: 36 }).references(() => users.id),
  ownerTeamId: varchar('owner_team_id', { length: 36 }).references(() => teams.id),
  identifierHint: varchar('identifier_hint', { length: 50 }),
  configUrl: varchar('config_url', { length: 2048 }),
  lastRotatedAt: timestamp('last_rotated_at', { withTimezone: true }),
  rotationPeriodDays: integer('rotation_period_days'),
  status: varchar('status', { length: 50 }).notNull().default('active'),
  enrichedBy: varchar('enriched_by', { length: 36 }).references(() => users.id),
  enrichedAt: timestamp('enriched_at', { withTimezone: true }),
  enrichmentSource: varchar('enrichment_source', { length: 50 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  serviceIdx: index('idx_identity_credentials_service').on(table.serviceId),
  keyTypeIdx: index('idx_identity_credentials_key_type').on(table.keyTypeId),
}))
