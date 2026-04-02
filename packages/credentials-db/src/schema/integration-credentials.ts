import { pgTable, varchar, text, timestamp } from 'drizzle-orm/pg-core'

export const integrationCredentials = pgTable('integration_credentials', {
  id: varchar('id', { length: 36 }).primaryKey(),
  integrationId: varchar('integration_id', { length: 36 }).notNull().unique(),
  organizationId: varchar('organization_id', { length: 36 }).notNull(),
  integrationType: varchar('integration_type', { length: 50 }).notNull(),
  // AES-256-GCM 暗号化済み（base64: iv + authTag + ciphertext）
  // NOTE: SA Key JSON 等は数千文字になるため text() を使用
  encryptedPayload: text('encrypted_payload').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
