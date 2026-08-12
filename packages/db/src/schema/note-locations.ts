import { pgTable, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { notes } from './notes'
import { identityLocations } from './identity-locations'

export const noteLocations = pgTable('note_locations', {
  id: varchar('id', { length: 36 }).primaryKey(),
  noteId: varchar('note_id', { length: 36 }).notNull().references(() => notes.id, { onDelete: 'cascade' }),
  locationId: varchar('location_id', { length: 36 }).notNull().references(() => identityLocations.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  noteIdx: index('idx_note_locations_note').on(table.noteId),
  locationIdx: index('idx_note_locations_location').on(table.locationId),
  noteLocationUniq: uniqueIndex('note_locations_note_location_unique').on(table.noteId, table.locationId),
}))
