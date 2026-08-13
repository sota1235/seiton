import { pgTable, varchar, timestamp, integer, uniqueIndex } from 'drizzle-orm/pg-core'
import { locationServicePresets } from './location-service-presets'

export const locationTypePresets = pgTable('location_type_presets', {
  id: varchar('id', { length: 36 }).primaryKey(),
  servicePresetId: varchar('service_preset_id', { length: 36 }).notNull().references(() => locationServicePresets.id),
  name: varchar('name', { length: 100 }).notNull(),
  // スキャナが location を書き込む際の解決に使う機械可読キー（表示名の変更に耐える）
  key: varchar('key', { length: 50 }).notNull().unique(),
  displayOrder: integer('display_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  serviceNameUniq: uniqueIndex('location_type_presets_service_name_unique').on(table.servicePresetId, table.name),
}))
