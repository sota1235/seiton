import { pgTable, text, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { identitySubstances } from './identity-substances'
import { users } from './users'

export const substanceAdmins = pgTable('substance_admins', {
  id: text('id').primaryKey(),
  substanceId: text('substance_id').notNull().references(() => identitySubstances.id),
  userId: text('user_id').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  substanceIdx: index('idx_substance_admins_substance').on(table.substanceId),
  userIdx: index('idx_substance_admins_user').on(table.userId),
  substanceUserUniq: uniqueIndex('substance_admins_substance_user_unique').on(table.substanceId, table.userId),
}))
