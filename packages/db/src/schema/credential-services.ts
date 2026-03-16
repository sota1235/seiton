import { pgTable, varchar, timestamp, boolean, uniqueIndex, index } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { credentialServicePresets } from './credential-service-presets'

export const credentialServices = pgTable('credential_services', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  presetId: varchar('preset_id', { length: 36 }).references(() => credentialServicePresets.id),
  name: varchar('name', { length: 100 }).notNull(),
  iconUrl: varchar('icon_url', { length: 2048 }),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  orgIdx: index('idx_credential_services_org').on(table.organizationId),
  orgPresetUniq: uniqueIndex('credential_services_org_preset_unique').on(table.organizationId, table.presetId),
  orgNameUniq: uniqueIndex('credential_services_org_name_unique').on(table.organizationId, table.name),
}))
