import { pgTable, varchar, timestamp, jsonb, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { integrations } from './integrations'

export const identityLocations = pgTable('identity_locations', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  integrationId: varchar('integration_id', { length: 36 }).notNull().references(() => integrations.id),
  integrationType: varchar('integration_type', { length: 50 }).notNull(),
  locationType: varchar('location_type', { length: 50 }).notNull(),
  identifier: varchar('identifier', { length: 500 }).notNull(),
  path: varchar('path', { length: 2048 }).notNull(),
  rawMetadata: jsonb('raw_metadata'),
  setterEmail: varchar('setter_email', { length: 254 }),
  note: varchar('note', { length: 5000 }),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  firstDetectedAt: timestamp('first_detected_at', { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  orgIdx: index('idx_identity_locations_org').on(table.organizationId),
  integrationIdx: index('idx_identity_locations_integration').on(table.integrationId),
  deletedIdx: index('idx_identity_locations_deleted').on(table.deletedAt),
  integrationTypeIdentifierUniq: uniqueIndex('identity_locations_integration_type_identifier_unique')
    .on(table.integrationId, table.locationType, table.identifier),
}))
