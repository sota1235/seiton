import { pgTable, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { identityLocations } from './identity-locations'
import { identitySubstances } from './identity-substances'

export const nhiLinks = pgTable('nhi_links', {
  id: varchar('id', { length: 36 }).primaryKey(),
  locationId: varchar('location_id', { length: 36 }).notNull().references(() => identityLocations.id),
  substanceId: varchar('substance_id', { length: 36 }).notNull().references(() => identitySubstances.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  locationIdx: index('idx_nhi_links_location').on(table.locationId),
  substanceIdx: index('idx_nhi_links_substance').on(table.substanceId),
  locationSubstanceUniq: uniqueIndex('nhi_links_location_substance_unique')
    .on(table.locationId, table.substanceId),
}))
