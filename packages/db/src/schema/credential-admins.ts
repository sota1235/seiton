import { pgTable, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { identityCredentials } from './identity-credentials'
import { users } from './users'

export const credentialAdmins = pgTable('credential_admins', {
  id: varchar('id', { length: 36 }).primaryKey(),
  credentialId: varchar('credential_id', { length: 36 }).notNull().references(() => identityCredentials.id),
  userId: varchar('user_id', { length: 36 }).notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  credentialIdx: index('idx_credential_admins_credential').on(table.credentialId),
  userIdx: index('idx_credential_admins_user').on(table.userId),
  credentialUserUniq: uniqueIndex('credential_admins_credential_user_unique').on(table.credentialId, table.userId),
}))
