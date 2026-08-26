import { pgTable, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { integrations } from './integrations'
import { users } from './users'

/**
 * 1Password インテグレーションの同期対象アイテム（spec-integration-1password.md §5.4）。
 *
 * スキャナが同期タグ付きのアイテムを「同期候補（pending）」として登録し、
 * ユーザーの承認（approved）で初めて identity_locations への同期対象になる。
 * タグ = 発見のシグナル、承認 = 台帳への確定、という二段構えのための状態テーブル。
 */
export const onepasswordSyncTargets = pgTable('onepassword_sync_targets', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  // インテグレーション切断時は候補・承認状態ごと削除する（切断後に意味を持たない）
  integrationId: varchar('integration_id', { length: 36 })
    .notNull()
    .references(() => integrations.id, { onDelete: 'cascade' }),
  // 1Password の Vault / Item UUID（26 文字の base32）。余裕を持たせて 36
  vaultId: varchar('vault_id', { length: 36 }).notNull(),
  itemId: varchar('item_id', { length: 36 }).notNull(),
  // 表示用キャッシュ。真実は 1Password 側にあり、スキャンのたびに上書きする
  vaultName: varchar('vault_name', { length: 200 }).notNull(),
  itemTitle: varchar('item_title', { length: 200 }).notNull(),
  // 'pending'（同期候補）| 'approved'（同期中）| 'dismissed'（却下 / 同期解除）
  status: varchar('status', { length: 50 }).notNull().default('pending'),
  firstDetectedAt: timestamp('first_detected_at', { withTimezone: true }).notNull().defaultNow(),
  // アイテムとして最後に検出された時刻（タグの有無を問わない）
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  // 同期タグ付きで最後に検出された時刻。lastSeenAt より古い＝タグが外れている（警告表示）
  lastTaggedAt: timestamp('last_tagged_at', { withTimezone: true }),
  // Vault の取得に成功したのにアイテムが見つからなかった最初の時刻（「未検出」警告）。
  // 再検出でクリアする。Vault 取得の失敗時は「見えなかっただけ」なのでセットしない
  missingSince: timestamp('missing_since', { withTimezone: true }),
  approvedByUserId: varchar('approved_by_user_id', { length: 36 }).references(() => users.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  integrationItemUniq: uniqueIndex('onepassword_sync_targets_integration_item_unique')
    .on(table.integrationId, table.itemId),
  orgIntegrationStatusIdx: index('idx_onepassword_sync_targets_org_integration_status')
    .on(table.organizationId, table.integrationId, table.status),
}))
