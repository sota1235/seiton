import { pgTable, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { teams } from './teams'
import { users } from './users'

export const teamMembers = pgTable('team_members', {
  id: varchar('id', { length: 36 }).primaryKey(),
  teamId: varchar('team_id', { length: 36 }).notNull().references(() => teams.id),
  userId: varchar('user_id', { length: 36 }).notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  teamIdx: index('idx_team_members_team').on(table.teamId),
  userIdx: index('idx_team_members_user').on(table.userId),
  teamUserUniq: uniqueIndex('team_members_team_user_unique').on(table.teamId, table.userId),
}))
