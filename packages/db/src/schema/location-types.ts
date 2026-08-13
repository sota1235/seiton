import { pgTable, varchar, timestamp, uniqueIndex, index } from 'drizzle-orm/pg-core'
import { locationServices } from './location-services'
import { locationTypePresets } from './location-type-presets'

export const locationTypes = pgTable('location_types', {
  id: varchar('id', { length: 36 }).primaryKey(),
  serviceId: varchar('service_id', { length: 36 }).notNull().references(() => locationServices.id, { onDelete: 'cascade' }),
  presetId: varchar('preset_id', { length: 36 }).references(() => locationTypePresets.id),
  name: varchar('name', { length: 100 }).notNull(),
  // プリセット由来の場合にプリセットの key をコピー（スキャナの解決用）。カスタムは NULL
  key: varchar('key', { length: 50 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  serviceIdx: index('idx_location_types_service').on(table.serviceId),
  // スキャナの resolveLocationType（key 検索）用
  keyIdx: index('idx_location_types_key').on(table.key),
  servicePresetUniq: uniqueIndex('location_types_service_preset_unique').on(table.serviceId, table.presetId),
  serviceNameUniq: uniqueIndex('location_types_service_name_unique').on(table.serviceId, table.name),
}))
