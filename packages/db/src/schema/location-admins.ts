import { pgTable, text, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { identityLocations } from './identity-locations'
import { users } from './users'

export const locationAdmins = pgTable('location_admins', {
  id: text('id').primaryKey(),
  locationId: text('location_id').notNull().references(() => identityLocations.id),
  userId: text('user_id').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  locationIdx: index('idx_location_admins_location').on(table.locationId),
  userIdx: index('idx_location_admins_user').on(table.userId),
  locationUserUniq: uniqueIndex('location_admins_location_user_unique').on(table.locationId, table.userId),
}))
