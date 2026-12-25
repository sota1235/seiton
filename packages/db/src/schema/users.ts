import { pgTable, varchar, timestamp, integer } from 'drizzle-orm/pg-core'
import type { UserRole } from '@seiton/shared'
import { organizations } from './organizations'

export const users = pgTable('users', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  email: varchar('email', { length: 254 }).notNull().unique(),
  name: varchar('name', { length: 100 }).notNull(),
  slackUserId: varchar('slack_user_id', { length: 50 }),
  role: varchar('role', { length: 50 }).$type<UserRole>().notNull().default('member'),
  // 無効化した時刻。NULL は有効。無効化されたユーザーはサインインできず、
  // サインイン中のセッションも次のアクセスから使えなくなる（退職者などのアクセスを止める）
  deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
  // セッションの世代。サインイン時にセッションへ写し、値が一致しないセッションは無効として扱う。
  // 無効化のたびに進めるため、あとで有効化しても、無効化より前のセッションは使えるようにならない
  sessionVersion: integer('session_version').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
