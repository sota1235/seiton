import { pgTable, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { identityLocations } from './identity-locations'
import { users } from './users'

export const locationAdmins = pgTable('location_admins', {
  id: varchar('id', { length: 36 }).primaryKey(),
  locationId: varchar('location_id', { length: 36 }).notNull().references(() => identityLocations.id),
  userId: varchar('user_id', { length: 36 }).notNull().references(() => users.id),
  // 'manual' = 画面などで追加した管理者、'label' = 接続先のラベルから設定した管理者。
  // スキャナが外してよいのは 'label' だけ（ADR 031）
  source: varchar('source', { length: 50 }).$type<'manual' | 'label'>().notNull().default('manual'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  locationIdx: index('idx_location_admins_location').on(table.locationId),
  userIdx: index('idx_location_admins_user').on(table.userId),
  locationUserUniq: uniqueIndex('location_admins_location_user_unique').on(table.locationId, table.userId),
}))
