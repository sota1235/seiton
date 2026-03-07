import { pgTable, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { identityLocations } from './identity-locations'
import { identityCredentials } from './identity-credentials'

export const nhiLinks = pgTable('nhi_links', {
  id: varchar('id', { length: 36 }).primaryKey(),
  locationId: varchar('location_id', { length: 36 }).notNull().references(() => identityLocations.id),
  credentialId: varchar('credential_id', { length: 36 }).notNull().references(() => identityCredentials.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  locationIdx: index('idx_nhi_links_location').on(table.locationId),
  credentialIdx: index('idx_nhi_links_credential').on(table.credentialId),
  locationCredentialUniq: uniqueIndex('nhi_links_location_credential_unique')
    .on(table.locationId, table.credentialId),
}))
