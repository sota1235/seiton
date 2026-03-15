import { pgTable, varchar, timestamp, integer } from 'drizzle-orm/pg-core'

export const credentialServicePresets = pgTable('credential_service_presets', {
  id: varchar('id', { length: 36 }).primaryKey(),
  name: varchar('name', { length: 100 }).notNull().unique(),
  iconUrl: varchar('icon_url', { length: 2048 }),
  integrationType: varchar('integration_type', { length: 50 }),
  displayOrder: integer('display_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
