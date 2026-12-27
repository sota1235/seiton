import { sql } from 'drizzle-orm'
import { index, pgTable, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core'
import { identityCredentials } from './identity-credentials'
import { identityLocations } from './identity-locations'
import { integrations } from './integrations'
import { organizations } from './organizations'
import { users } from './users'

/** 要対応の対象（Credential / Location）と外部の Issue の紐付け（docs/specs/spec-issue-tracker.md §4） */
export const issueLinks = pgTable('issue_links', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  integrationId: varchar('integration_id', { length: 36 }).notNull().references(() => integrations.id, { onDelete: 'cascade' }),
  // 'credential' | 'location'。対象が削除されて ID が NULL になっても、どちらだったかを残す
  subjectType: varchar('subject_type', { length: 50 }).notNull(),
  credentialId: varchar('credential_id', { length: 36 }).references(() => identityCredentials.id, { onDelete: 'set null' }),
  locationId: varchar('location_id', { length: 36 }).references(() => identityLocations.id, { onDelete: 'set null' }),
  // 'creating' | 'open' | 'closed' | 'unavailable'
  status: varchar('status', { length: 50 }).notNull(),
  // 作成したリポジトリ（owner/repo）。接続の設定を変えても、この Issue の場所は変わらない
  externalContainer: varchar('external_container', { length: 200 }).notNull(),
  externalId: varchar('external_id', { length: 100 }),
  externalNodeId: varchar('external_node_id', { length: 100 }),
  externalUrl: varchar('external_url', { length: 2048 }),
  externalAssignee: varchar('external_assignee', { length: 100 }),
  externalUpdatedAt: timestamp('external_updated_at', { withTimezone: true }),
  // NULL = 同期中
  endedAt: timestamp('ended_at', { withTimezone: true }),
  // 'resolved' | 'subject_deleted' | 'disconnected' | 'unlinked'
  endReason: varchar('end_reason', { length: 50 }),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
  lastError: varchar('last_error', { length: 2000 }),
  createdBy: varchar('created_by', { length: 36 }).notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  // 1 つの対象に、同期中の Issue は 1 件まで
  activeCredentialUniq: uniqueIndex('issue_links_active_credential_unique')
    .on(table.credentialId)
    .where(sql`${table.endedAt} IS NULL`),
  activeLocationUniq: uniqueIndex('issue_links_active_location_unique')
    .on(table.locationId)
    .where(sql`${table.endedAt} IS NULL`),
  organizationIdx: index('idx_issue_links_organization').on(table.organizationId),
  integrationIdx: index('idx_issue_links_integration').on(table.integrationId),
}))
