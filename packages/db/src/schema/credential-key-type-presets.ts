import { pgTable, varchar, timestamp, integer, uniqueIndex } from 'drizzle-orm/pg-core'
import { credentialServicePresets } from './credential-service-presets'

export const credentialKeyTypePresets = pgTable('credential_key_type_presets', {
  id: varchar('id', { length: 36 }).primaryKey(),
  servicePresetId: varchar('service_preset_id', { length: 36 }).notNull().references(() => credentialServicePresets.id),
  name: varchar('name', { length: 100 }).notNull(),
  displayOrder: integer('display_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  serviceNameUniq: uniqueIndex('credential_key_type_presets_service_name_unique').on(table.servicePresetId, table.name),
}))
