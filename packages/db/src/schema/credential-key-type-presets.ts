import { pgTable, varchar, timestamp, integer, uniqueIndex } from 'drizzle-orm/pg-core'
import { servicePresets } from './service-presets'

export const credentialKeyTypePresets = pgTable('credential_key_type_presets', {
  id: varchar('id', { length: 36 }).primaryKey(),
  servicePresetId: varchar('service_preset_id', { length: 36 }).notNull().references(() => servicePresets.id),
  name: varchar('name', { length: 100 }).notNull(),
  displayOrder: integer('display_order').notNull().default(0),
  // 廃止方法（発行元でのキー失効手順）の公式ドキュメント URL。なければ NULL
  revocationGuideUrl: varchar('revocation_guide_url', { length: 2048 }),
  // 廃止方法のテキスト手順（seiton が持つ）。公式ドキュメントを補足・代替する
  revocationGuideText: varchar('revocation_guide_text', { length: 2000 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  serviceNameUniq: uniqueIndex('credential_key_type_presets_service_name_unique').on(table.servicePresetId, table.name),
}))
