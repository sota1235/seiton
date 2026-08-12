import { pgTable, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { notes } from './notes'
import { users } from './users'

export const noteAdmins = pgTable('note_admins', {
  id: varchar('id', { length: 36 }).primaryKey(),
  noteId: varchar('note_id', { length: 36 }).notNull().references(() => notes.id, { onDelete: 'cascade' }),
  userId: varchar('user_id', { length: 36 }).notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  noteIdx: index('idx_note_admins_note').on(table.noteId),
  userIdx: index('idx_note_admins_user').on(table.userId),
  noteUserUniq: uniqueIndex('note_admins_note_user_unique').on(table.noteId, table.userId),
}))
