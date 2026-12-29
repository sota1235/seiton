import { pgTable, varchar, timestamp, integer, index, uniqueIndex, jsonb, type AnyPgColumn } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'
import { users } from './users'
import { teams } from './teams'
import { services } from './services'
import { credentialKeyTypes } from './credential-key-types'
import { integrations } from './integrations'

export const identityCredentials = pgTable('identity_credentials', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  serviceId: varchar('service_id', { length: 36 }).notNull().references(() => services.id),
  keyTypeId: varchar('key_type_id', { length: 36 }).notNull().references(() => credentialKeyTypes.id),
  // 一覧で「何の Credential か」を見分けるための任意の表示名。人間が自由に編集できる。
  // 自動同期（スキャナ・インテグレーション）で作成された行は作成時のみ自動生成し、以後スキャナは上書きしない
  name: varchar('name', { length: 200 }),
  purpose: varchar('purpose', { length: 500 }),
  permissions: jsonb('permissions'),
  sensitivityLevel: varchar('sensitivity_level', { length: 50 }).notNull().default('medium'),
  ownerUserId: varchar('owner_user_id', { length: 36 }).references(() => users.id),
  ownerTeamId: varchar('owner_team_id', { length: 36 }).references(() => teams.id),
  identifierHint: varchar('identifier_hint', { length: 50 }),
  configUrl: varchar('config_url', { length: 2048 }),
  lastRotatedAt: timestamp('last_rotated_at', { withTimezone: true }),
  // 最後に使われた日時。スキャナが取得できた場合のみ入る（手動入力の Credential では null）。
  // 「作られてから一度も使われていない」「長期間使われていない」鍵の判別に使う
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  rotationPeriodDays: integer('rotation_period_days'),
  // 台帳ライフサイクル: 'active' | 'archived'（spec-inventory-lifecycle.md）。
  // 「発行元での事実」はここではなく issuer_* 列に持つ
  status: varchar('status', { length: 50 }).notNull().default('active'),
  // この行を同期しているインテグレーション。NULL = 手動管理（発行元同期の対象外）
  sourceIntegrationId: varchar('source_integration_id', { length: 36 }).references(() => integrations.id),
  // 発行元が返した状態をそのまま保持する（マッピングで潰さない）。書き手はスキャナのみ
  issuerStatus: varchar('issuer_status', { length: 50 }),
  // 発行元でのキー ID（例: apikey_01...）。スキャン結果との突合キー
  issuerCredentialId: varchar('issuer_credential_id', { length: 100 }),
  // 発行元が決めた有効期限。NULL = 期限なし、または取得できない連携。書き手はスキャナのみ
  issuerExpiresAt: timestamp('issuer_expires_at', { withTimezone: true }),
  // 発行元の一覧を取得する単位（例: Google Cloud のプロジェクト ID）。一部の単位だけ取得に失敗したとき、
  // 取得できた単位に限って消失を判定するために使う。NULL = 単位を分けない連携、または未記録
  issuerScope: varchar('issuer_scope', { length: 100 }),
  // 正常なスキャンで発行元の一覧から消えていた最初の時刻。再検出でクリア（消失 ≠ 失効）
  issuerMissingSince: timestamp('issuer_missing_since', { withTimezone: true }),
  // 発行元の情報を最後に正常取得できた時刻
  issuerSyncedAt: timestamp('issuer_synced_at', { withTimezone: true }),
  // 人間による廃止予定の宣言（当面は 'revoke' のみ）。書き手は人間のみ
  plannedAction: varchar('planned_action', { length: 50 }),
  // 廃止予定を宣言した理由のメモ。宣言の取り消しで NULL に戻る（監査ログには残る）
  plannedActionNote: varchar('planned_action_note', { length: 500 }),
  // このキーの前に使っていたキー（入れ替え元）。古いキーから情報を引き継いだときに入る
  // （docs/adr/034-credential-replacement.md）。書き手は人間のみ
  replacesCredentialId: varchar('replaces_credential_id', { length: 36 })
    .references((): AnyPgColumn => identityCredentials.id, { onDelete: 'set null' }),
  // セットされている場合、この行は当該インテグレーションの認証情報を表すシステム管理レコード
  // （spec-integration-credential-self-management.md）。接続中はライフサイクル操作をロックする
  managedIntegrationId: varchar('managed_integration_id', { length: 36 }).references(() => integrations.id),
  enrichedBy: varchar('enriched_by', { length: 36 }).references(() => users.id),
  enrichedAt: timestamp('enriched_at', { withTimezone: true }),
  enrichmentSource: varchar('enrichment_source', { length: 50 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  serviceIdx: index('idx_identity_credentials_service').on(table.serviceId),
  keyTypeIdx: index('idx_identity_credentials_key_type').on(table.keyTypeId),
  sourceIntegrationIdx: index('idx_identity_credentials_source_integration').on(table.sourceIntegrationId),
  // 要対応タスクの導出・一覧の基本条件（organization_id + status）
  orgStatusIdx: index('idx_identity_credentials_org_status').on(table.organizationId, table.status),
  // 1 インテグレーションにつき管理 Credential は 1 行
  managedIntegrationUniq: uniqueIndex('identity_credentials_managed_integration_unique')
    .on(table.managedIntegrationId),
  // 1 つのキーの入れ替え先は 1 つだけ
  replacesUniq: uniqueIndex('identity_credentials_replaces_credential_unique')
    .on(table.replacesCredentialId),
}))
