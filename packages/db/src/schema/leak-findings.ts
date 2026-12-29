import { integer, pgTable, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core'
import type { LeakKeyKind, LeakSource } from '@seiton/shared'
import { organizations } from './organizations'

/**
 * シークレットスキャナが見つけた、漏洩したキーの場所（docs/specs/spec-leak-matching.md §3）。
 * キーの値は受け取らず、公開の識別子だけを持つ。Credential との対応は保存せず、読むときに突合する
 */
export const leakFindings = pgTable('leak_findings', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  // 'aws_access_key' | 'gcp_service_account_key'
  keyKind: varchar('key_kind', { length: 50 }).$type<LeakKeyKind>().notNull(),
  // Access Key ID または private_key_id。identity_credentials.identifier_hint と突合する
  identifier: varchar('identifier', { length: 50 }).notNull(),
  // owner/repo
  repository: varchar('repository', { length: 200 }).notNull(),
  // github.com など。分からなければ空文字（一意インデックスに含めるため null にしない）
  repositoryHost: varchar('repository_host', { length: 253 }).notNull().default(''),
  path: varchar('path', { length: 2048 }).notNull(),
  // path の SHA-256（hex）。path は長く、そのままでは一意インデックスの上限を超えうる
  pathHash: varchar('path_hash', { length: 64 }).notNull(),
  line: integer('line').notNull(),
  commitSha: varchar('commit_sha', { length: 64 }).notNull(),
  // 検出したツール
  source: varchar('source', { length: 50 }).$type<LeakSource>().notNull(),
  firstDetectedAt: timestamp('first_detected_at', { withTimezone: true }).notNull(),
  lastDetectedAt: timestamp('last_detected_at', { withTimezone: true }).notNull(),
  // このキーの漏洩を Slack に知らせた日時。同じキーのどれかの行に入っていれば、もう知らせない
  notifiedAt: timestamp('notified_at', { withTimezone: true }),
}, (table) => ({
  placeUniq: uniqueIndex('leak_findings_place_unique')
    .on(table.organizationId, table.identifier, table.repositoryHost, table.repository, table.pathHash),
}))
