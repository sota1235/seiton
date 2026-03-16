import { pgTable, varchar, timestamp, uniqueIndex, index } from 'drizzle-orm/pg-core'
import { credentialServices } from './credential-services'
import { credentialKeyTypePresets } from './credential-key-type-presets'

export const credentialKeyTypes = pgTable('credential_key_types', {
  id: varchar('id', { length: 36 }).primaryKey(),
  serviceId: varchar('service_id', { length: 36 }).notNull().references(() => credentialServices.id, { onDelete: 'cascade' }),
  presetId: varchar('preset_id', { length: 36 }).references(() => credentialKeyTypePresets.id),
  name: varchar('name', { length: 100 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  serviceIdx: index('idx_credential_key_types_service').on(table.serviceId),
  servicePresetUniq: uniqueIndex('credential_key_types_service_preset_unique').on(table.serviceId, table.presetId),
  serviceNameUniq: uniqueIndex('credential_key_types_service_name_unique').on(table.serviceId, table.name),
}))
