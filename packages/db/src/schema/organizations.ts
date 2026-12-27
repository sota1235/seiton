import { pgTable, varchar, timestamp } from 'drizzle-orm/pg-core'

export const organizations = pgTable('organizations', {
  id: varchar('id', { length: 36 }).primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  domain: varchar('domain', { length: 253 }).notNull().unique(),
  // 期限の通知を送る Slack チャンネルの ID。NULL = 通知しない
  slackNotificationChannelId: varchar('slack_notification_channel_id', { length: 50 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
