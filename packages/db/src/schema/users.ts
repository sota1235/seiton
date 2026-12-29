import { sql } from 'drizzle-orm'
import { pgTable, varchar, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import type { UserRole } from '@seiton/shared'
import { organizations } from './organizations'

export const users = pgTable('users', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  email: varchar('email', { length: 254 }).notNull(),
  name: varchar('name', { length: 100 }).notNull(),
  // 使っていない。Slack のユーザーとは、操作や送信のたびにメールアドレスで照合する（ADR 035）
  slackUserId: varchar('slack_user_id', { length: 50 }),
  role: varchar('role', { length: 50 }).$type<UserRole>().notNull().default('member'),
  // 組織から外した日時。操作の履歴に名前を残すため、行は消さない。
  // 在籍中の人だけを扱うクエリには isNull(users.removedAt) を付ける
  removedAt: timestamp('removed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  activeEmailUniq: uniqueIndex('users_active_email_unique').on(table.email).where(sql`${table.removedAt} IS NULL`),
}))
