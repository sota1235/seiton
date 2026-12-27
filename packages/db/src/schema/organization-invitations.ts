import { index, pgTable, timestamp, varchar } from 'drizzle-orm/pg-core'
import type { UserRole } from '@seiton/shared'
import { organizations } from './organizations'

/**
 * まだログインしていない人への招待。本人がログインすると、ユーザーを作って行を消す。
 * ログインした人の組織を 1 つに決められるよう、1 つのメールアドレスは 1 つの組織だけが招待できる
 */
export const organizationInvitations = pgTable('organization_invitations', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  // 小文字にそろえて保存する
  email: varchar('email', { length: 254 }).notNull().unique(),
  role: varchar('role', { length: 50 }).$type<UserRole>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  organizationIdx: index('organization_invitations_organization_id_idx').on(table.organizationId),
}))
