import { pgTable, text, timestamp, jsonb, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { integrations } from './integrations'

export const identityLocations = pgTable('identity_locations', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id),
  integrationId: text('integration_id').notNull().references(() => integrations.id),
  integrationType: text('integration_type').notNull(),
  locationType: text('location_type').notNull(),
  identifier: text('identifier').notNull(),
  path: text('path').notNull(),
  rawMetadata: jsonb('raw_metadata'),
  setterEmail: text('setter_email'),
  note: text('note'),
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
