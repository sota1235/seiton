import { index, pgTable, timestamp, varchar } from 'drizzle-orm/pg-core'
import { identityLocations } from './identity-locations'
import { organizations } from './organizations'
import { users } from './users'

/**
 * 未紐付けの Location の情報を、Slack の DM で誰に依頼しているか（docs/specs/spec-slack-app.md §3）。
 * Location ごとに今の依頼だけを持つ。過去の依頼は監査ログに残る
 */
export const inputRequests = pgTable('input_requests', {
  locationId: varchar('location_id', { length: 36 })
    .primaryKey()
    .references(() => identityLocations.id, { onDelete: 'cascade' }),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  // 最初に依頼した人。転送されても変わらず、「わからない」と答えたことはこの人に知らせる
  requestedBy: varchar('requested_by', { length: 36 }).notNull().references(() => users.id),
  // 今、回答を待っている人
  requestedTo: varchar('requested_to', { length: 36 }).notNull().references(() => users.id),
  // 'waiting' = 回答待ち、'declined' = 「わからない」と回答された
  status: varchar('status', { length: 50 }).$type<'waiting' | 'declined'>().notNull(),
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull(),
}, (table) => ({
  organizationIdx: index('idx_input_requests_organization').on(table.organizationId),
}))
