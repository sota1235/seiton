import { boolean, pgTable, varchar, timestamp } from 'drizzle-orm/pg-core'

export const organizations = pgTable('organizations', {
  id: varchar('id', { length: 36 }).primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  // 期限の通知を送る Slack チャンネルの ID。NULL = 通知しない
  slackNotificationChannelId: varchar('slack_notification_channel_id', { length: 50 }),
  // 期限が近い・過ぎた Credential を、その管理者に Slack の DM で送るか（ADR 037）
  deadlineDmEnabled: boolean('deadline_dm_enabled').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
