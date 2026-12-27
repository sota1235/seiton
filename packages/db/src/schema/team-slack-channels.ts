import { pgTable, varchar, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import { teams } from './teams'

/** チームの通知チャンネル。チームに属するため、組織は teams を通して決まる */
export const teamSlackChannels = pgTable('team_slack_channels', {
  id: varchar('id', { length: 36 }).primaryKey(),
  teamId: varchar('team_id', { length: 36 }).notNull().references(() => teams.id),
  channelId: varchar('channel_id', { length: 50 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  teamChannelUniq: uniqueIndex('team_slack_channels_team_channel_unique').on(table.teamId, table.channelId),
}))
