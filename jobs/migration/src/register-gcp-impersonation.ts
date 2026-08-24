/**
 * Google Cloud キーレス連携（impersonation）の credential を投入する管理スクリプト。
 *
 * K2 の接続 UI ができるまでの検証用（docs/spec-gcp-keyless.md §8 Phase K1）。
 * credentials DB は AES 暗号化されており SQL の直接 INSERT ができないため、
 * migration イメージに同梱してサーバー環境の暗号鍵で storeCredential を実行する。
 *
 * 実行方法（staging）: migration ジョブのコンテナ引数と環境変数を上書きして実行する
 *
 *   gcloud run jobs execute seiton-migration-staging \
 *     --region asia-northeast1 --wait \
 *     --args="--import,tsx/esm,src/register-gcp-impersonation.ts" \
 *     --update-env-vars="TENANT_SA_EMAIL=tenant-test@seiton-agents-staging.iam.gserviceaccount.com,SCAN_GCP_PROJECT_ID=seiton-staging"
 *
 * 環境変数:
 * - TENANT_SA_EMAIL           impersonate するテナント SA のメールアドレス（必須）
 * - SCAN_GCP_PROJECT_ID       スキャン対象の Project ID（SCAN_GCP_ORGANIZATION_ID とどちらか一方）
 * - SCAN_GCP_ORGANIZATION_ID  スキャン対象の組織 ID（数値）
 * - SEITON_ORGANIZATION_ID    登録先の seiton 組織 ID。組織が 1 つだけなら省略可
 * - INTEGRATION_DISPLAY_NAME  表示名（省略時: "Google Cloud (keyless)"）
 */
import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import { db, integrations, organizations } from '@seiton/db'
import {
  extractPublicIntegrationConfig,
  storeCredential,
  type GCPImpersonationCredentialPayload,
} from '@seiton/credentials-db'
import { normalizeGCPServiceAccountEmail } from '@seiton/shared/gcp-service-account-email'

async function resolveOrganizationId(explicitId: string | undefined): Promise<string> {
  if (explicitId) {
    const org = await db.query.organizations.findFirst({
      columns: { id: true },
      where: eq(organizations.id, explicitId),
    })
    if (!org) throw new Error(`組織が見つかりません: SEITON_ORGANIZATION_ID=${explicitId}`)
    return org.id
  }
  const all = await db.query.organizations.findMany({ columns: { id: true, name: true } })
  if (all.length === 1 && all[0]) return all[0].id
  throw new Error(
    `組織が ${all.length} 件あるため自動選択できません。SEITON_ORGANIZATION_ID を指定してください: ` +
      all.map((o) => `${o.id} (${o.name})`).join(', '),
  )
}

async function main() {
  const serviceAccountEmail = normalizeGCPServiceAccountEmail(process.env['TENANT_SA_EMAIL'])
  if (!serviceAccountEmail) {
    throw new Error(
      'TENANT_SA_EMAIL にサービスアカウントのメールアドレスを指定してください（例: tenant-test@seiton-agents-staging.iam.gserviceaccount.com）',
    )
  }

  const scanProjectId = process.env['SCAN_GCP_PROJECT_ID']?.trim() || null
  const scanOrganizationId = process.env['SCAN_GCP_ORGANIZATION_ID']?.trim() || null
  if ((scanProjectId === null) === (scanOrganizationId === null)) {
    throw new Error('SCAN_GCP_PROJECT_ID か SCAN_GCP_ORGANIZATION_ID のどちらか一方を指定してください')
  }

  const organizationId = await resolveOrganizationId(process.env['SEITON_ORGANIZATION_ID']?.trim() || undefined)
  const displayName = process.env['INTEGRATION_DISPLAY_NAME']?.trim() || 'Google Cloud (keyless)'

  const payload: GCPImpersonationCredentialPayload = {
    type: 'gcp',
    authMethod: 'impersonation',
    serviceAccountEmail,
    organizationId: scanOrganizationId,
    projectId: scanProjectId,
  }

  // web の POST /api/integrations と同じ構成で登録する
  // （セルフインベントリ同期は K3 で impersonation 対応するまで行わない）
  const [created] = await db
    .insert(integrations)
    .values({
      id: createId(),
      organizationId,
      type: 'gcp',
      displayName,
      config: extractPublicIntegrationConfig(payload),
      status: 'active',
    })
    .returning()
  if (!created) throw new Error('integrations の INSERT に失敗しました')

  await storeCredential({
    integrationId: created.id,
    organizationId,
    integrationType: 'gcp',
    payload,
  })

  console.log(`[register-gcp-impersonation] 登録しました: integration=${created.id} (${displayName})`)
  console.log(`  tenant SA : ${serviceAccountEmail}`)
  console.log(`  scan 対象 : ${scanOrganizationId ? `organization ${scanOrganizationId}` : `project ${scanProjectId}`}`)
  console.log('  次の手順 : Integrations 画面からスキャンを実行して結果を確認してください')
  process.exit(0)
}

main().catch((err) => {
  console.error('[register-gcp-impersonation] 失敗しました:', err)
  process.exit(1)
})
