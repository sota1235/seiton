import { createId } from '@paralleldrive/cuid2'
import { and, eq, inArray, ne } from 'drizzle-orm'
import { normalizeGCPServiceAccountEmail } from '@seiton/shared/gcp-service-account-email'
import { db } from '../index'
import { gcpTenantServiceAccounts } from '../schema/gcp-tenant-service-accounts'
import { integrations } from '../schema/integrations'

/**
 * キーレス連携（Google Cloud・Anthropic）のテナント SA 台帳のサービス層
 * （docs/specs/spec-gcp-keyless.md 案 B、docs/specs/spec-anthropic-keyless.md）。
 *
 * この台帳は「どの組織がどの SA を使ってよいか」の唯一の情報源であり、
 * confused deputy 対策の実体である。SA の実体（GCP 側）の作成・無効化は
 * web の `apps/web/src/lib/gcp-tenant-provisioning.ts` が行い、
 * ここは台帳の読み書きだけを担う。
 */

export type GCPTenantServiceAccount = typeof gcpTenantServiceAccounts.$inferSelect

/** 組織のテナント SA を取得する。未発行なら null */
export async function findTenantServiceAccount(
  organizationId: string,
): Promise<GCPTenantServiceAccount | null> {
  const row = await db.query.gcpTenantServiceAccounts.findFirst({
    where: eq(gcpTenantServiceAccounts.organizationId, organizationId),
  })
  return row ?? null
}

export type RecordTenantServiceAccountParams = {
  organizationId: string
  agentsProjectId: string
  accountId: string
  email: string
  /** SA の一意の ID。IAM API から取得できなかったときは null（次の発行 API の呼び出しで埋める） */
  uniqueId: string | null
}

/**
 * テナント SA を台帳に記録する（既にあれば active に戻す）。
 *
 * GCP 側の SA 作成が成功した後に呼ぶこと。再接続で無効化済みの SA を有効に
 * 戻す経路も兼ねるため、status と disabled_at を明示的に戻す。
 */
export async function recordTenantServiceAccount(
  params: RecordTenantServiceAccountParams,
): Promise<GCPTenantServiceAccount> {
  const { organizationId, agentsProjectId, accountId, email, uniqueId } = params

  const [row] = await db
    .insert(gcpTenantServiceAccounts)
    .values({
      id: createId(),
      organizationId,
      agentsProjectId,
      accountId,
      email,
      uniqueId,
      status: 'active',
    })
    .onConflictDoUpdate({
      target: gcpTenantServiceAccounts.organizationId,
      set: {
        agentsProjectId,
        accountId,
        email,
        uniqueId,
        status: 'active',
        disabledAt: null,
        updatedAt: new Date(),
      },
    })
    .returning()

  if (!row) throw new Error('テナント SA の記録に失敗しました')
  return row
}

/** テナント SA を無効化済みとして記録する（GCP 側の disable 成功後に呼ぶ） */
export async function markTenantServiceAccountDisabled(organizationId: string): Promise<void> {
  await db
    .update(gcpTenantServiceAccounts)
    .set({ status: 'disabled', disabledAt: new Date(), updatedAt: new Date() })
    .where(eq(gcpTenantServiceAccounts.organizationId, organizationId))
}

/**
 * 組織に、指定したインテグレーション以外でテナント SA を使う接続が残っているか。
 *
 * 切断時にテナント SA を無効化してよいかの判定に使う（残っていれば無効化しない）。
 * 同じ SA を Google Cloud と Anthropic で共用するため、両方を数える
 * （docs/specs/spec-anthropic-keyless.md §5）。
 *
 * - Google Cloud は認証方式を問わず数える
 * - Anthropic はキーレスの接続だけを数える。方式の記録がない既存の接続は Admin API キー方式
 *
 * 呼び出し元（DELETE /api/integrations/[id]）は削除トランザクションのコミット後に
 * 呼ぶため、消えた行が数に入らないよう対象のインテグレーション ID を除外して数える。
 * トランザクション外の判定なので、並行する接続作成とはわずかに競合しうる。誤って
 * 無効化しても、接続ダイアログを開き直せば発行 API の enable で復旧する。
 */
export async function hasOtherTenantServiceAccountIntegrations(
  organizationId: string,
  excludeIntegrationId: string,
): Promise<boolean> {
  const rows = await db.query.integrations.findMany({
    columns: { type: true, config: true },
    where: and(
      eq(integrations.organizationId, organizationId),
      inArray(integrations.type, ['gcp', 'anthropic']),
      ne(integrations.id, excludeIntegrationId),
      // 切断済み（disconnected）の行は接続として数えない（SA を無効化してよい）
      ne(integrations.status, 'disconnected'),
    ),
  })
  return rows.some(
    (row) =>
      row.type === 'gcp' ||
      (row.config as Record<string, unknown> | null)?.['anthropicAuthMethod'] === 'workload_identity',
  )
}

/**
 * credential のテナント SA が、その組織に払い出したものと一致するかを検証する。
 *
 * **confused deputy 対策の要**（docs/specs/spec-gcp-keyless.md §5）。接続の作成時は
 * サーバが SA を解決するため不一致は起こらないが、credentials DB へ直接投入する
 * 運用経路（K1 の管理スクリプト等）が存在するため、スキャン実行時にも検証する。
 *
 * 台帳が disabled の行も弾く。切断で無効化した SA は組織のものであっても
 * 使わせない（GCP 側の disable が失敗していた場合に、失効させたはずの SA で
 * スキャンが成功してしまうのを防ぐ）。
 */
export async function isTenantServiceAccountOwnedBy(
  organizationId: string,
  serviceAccountEmail: unknown,
): Promise<boolean> {
  // credentials DB のペイロードはスキーマ検証なしで JSON.parse されるため、
  // 手動投入レコードの型違い・表記揺れ（大文字混じり等）で誤判定しないよう正規化する
  const normalized = normalizeGCPServiceAccountEmail(serviceAccountEmail)
  if (!normalized) return false

  const row = await findTenantServiceAccount(organizationId)
  return (
    row !== null &&
    row.status === 'active' &&
    normalizeGCPServiceAccountEmail(row.email) === normalized
  )
}
