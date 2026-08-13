import { pgTable, varchar, timestamp, boolean, uniqueIndex, index } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { servicePresets } from './service-presets'

// Credential のキータイプと Location のロケーションタイプの両方がぶら下がる
// 組織ごとの共有サービス（spec-unified-service.md）
export const services = pgTable('services', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  presetId: varchar('preset_id', { length: 36 }).references(() => servicePresets.id),
  name: varchar('name', { length: 100 }).notNull(),
  iconUrl: varchar('icon_url', { length: 2048 }),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  orgIdx: index('idx_services_org').on(table.organizationId),
  orgPresetUniq: uniqueIndex('services_org_preset_unique').on(table.organizationId, table.presetId),
  orgNameUniq: uniqueIndex('services_org_name_unique').on(table.organizationId, table.name),
}))
