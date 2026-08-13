import { pgTable, varchar, timestamp, boolean, uniqueIndex, index } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { locationServicePresets } from './location-service-presets'

export const locationServices = pgTable('location_services', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  presetId: varchar('preset_id', { length: 36 }).references(() => locationServicePresets.id),
  name: varchar('name', { length: 100 }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  orgIdx: index('idx_location_services_org').on(table.organizationId),
  orgPresetUniq: uniqueIndex('location_services_org_preset_unique').on(table.organizationId, table.presetId),
  orgNameUniq: uniqueIndex('location_services_org_name_unique').on(table.organizationId, table.name),
}))
