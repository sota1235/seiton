import { pgTable, varchar, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import { organizations } from './organizations'

/**
 * キーレス連携のテナント専用サービスアカウント（docs/specs/spec-gcp-keyless.md 案 B）。
 * Google Cloud のほか、Anthropic の接続にも使う（docs/specs/spec-anthropic-keyless.md）。
 *
 * seiton が自身のエージェントプロジェクトに組織ごと 1 つ払い出す SA の台帳。
 * 顧客はこの SA に閲覧ロールを付与し、scanner は自身の実行 SA から impersonate する。
 *
 * **この表が confused deputy 対策の実体である。** 「どの組織がどの SA を使ってよいか」
 * の唯一の情報源であり、接続の作成時（サーバ側で SA を解決する）とスキャンの実行時
 * （credential の SA と突き合わせる）の 2 箇所で参照する。組織ごとに 1 行に制限して
 * いるため、他テナントの SA を自分の接続に紐付けることが構造的にできない。
 *
 * SA はインテグレーション単位ではなく**組織単位**で共有する。サービスアカウントは
 * プロジェクトあたり既定 100 個のクォータがあり、接続ごとに払い出すと早期に枯渇するため。
 */
export const gcpTenantServiceAccounts = pgTable('gcp_tenant_service_accounts', {
  id: varchar('id', { length: 36 }).primaryKey(),
  // 組織ごとに 1 つ。切断しても行は残し、status で有効・無効を表す
  organizationId: varchar('organization_id', { length: 36 })
    .notNull()
    .references(() => organizations.id),
  // SA を収容する seiton 側のエージェントプロジェクト。将来クォータでシャーディングする
  // 可能性があるため、プロジェクト ID も行ごとに保持する（GCP のプロジェクト ID は最大 30 文字）
  agentsProjectId: varchar('agents_project_id', { length: 30 }).notNull(),
  // SA の account_id 部分（GCP の制約は 6〜30 文字の小文字英数字とハイフン）
  accountId: varchar('account_id', { length: 30 }).notNull(),
  email: varchar('email', { length: 254 }).notNull(),
  // SA の一意の ID（数字）。Anthropic のルールで ID トークンの sub と照合する値として画面に出す。
  // 列を足す前に発行した行は null で、次に接続ダイアログでキーレスを選んだときに埋まる
  uniqueId: varchar('unique_id', { length: 30 }),
  // 'active' | 'disabled'（この SA を使う接続が組織に 0 件になったときに無効化する）
  status: varchar('status', { length: 50 }).notNull().default('active'),
  disabledAt: timestamp('disabled_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  organizationUniq: uniqueIndex('gcp_tenant_service_accounts_organization_unique')
    .on(table.organizationId),
  emailUniq: uniqueIndex('gcp_tenant_service_accounts_email_unique').on(table.email),
}))
