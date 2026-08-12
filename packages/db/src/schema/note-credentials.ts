import { pgTable, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { notes } from './notes'
import { identityCredentials } from './identity-credentials'

export const noteCredentials = pgTable('note_credentials', {
  id: varchar('id', { length: 36 }).primaryKey(),
  noteId: varchar('note_id', { length: 36 }).notNull().references(() => notes.id, { onDelete: 'cascade' }),
  credentialId: varchar('credential_id', { length: 36 }).notNull().references(() => identityCredentials.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  noteIdx: index('idx_note_credentials_note').on(table.noteId),
  credentialIdx: index('idx_note_credentials_credential').on(table.credentialId),
  noteCredentialUniq: uniqueIndex('note_credentials_note_credential_unique').on(table.noteId, table.credentialId),
}))
