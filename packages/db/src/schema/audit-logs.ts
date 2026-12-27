import { pgTable, varchar, timestamp, jsonb, index } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'

export const auditLogs = pgTable('audit_logs', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  // 'user' | 'api_token' | 'slack_user' | 'system'（packages/db/src/actor.ts）
  actorType: varchar('actor_type', { length: 50 }).notNull(),
  // 操作したユーザー。api_token 経由でもユーザー ID が入る（トークン ID は api_token_id）
  actorId: varchar('actor_id', { length: 36 }),
  // actor_type = 'api_token' のときのみ。FK は張らない（トークン削除後も履歴を残すため）
  apiTokenId: varchar('api_token_id', { length: 36 }),
  action: varchar('action', { length: 100 }).notNull(),
  resourceType: varchar('resource_type', { length: 50 }).notNull(),
  resourceId: varchar('resource_id', { length: 36 }).notNull(),
  before: jsonb('before'),
  after: jsonb('after'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  resourceIdx: index('idx_audit_logs_resource').on(table.resourceType, table.resourceId),
  orgCreatedAtIdx: index('idx_audit_logs_org').on(table.organizationId, table.createdAt),
}))
