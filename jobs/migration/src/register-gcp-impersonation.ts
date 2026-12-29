/**
 * Google Cloud キーレス連携（impersonation）の credential を投入する管理スクリプト。
 *
 * K2 の接続 UI ができるまでの検証用（docs/specs/spec-gcp-keyless.md §8 Phase K1）。
 * credentials DB は AES 暗号化されており SQL の直接 INSERT ができないため、
 * migration イメージに同梱してサーバー環境の暗号鍵で storeCredential を実行する。
 *
 * 実行方法（staging）: migration ジョブの定義を一時的に書き換えて実行し、元に戻す。
 * `gcloud run jobs execute` の実行時オーバーライド（--args / --update-env-vars）は
 * allowlist 制のため、有効化されていないプロジェクトでは gcloud がクラッシュする。
 * 常時使える `gcloud run jobs update` で定義を差し替える方式にしている。
 *
 *   REGION=asia-northeast1
 *   PROJECT=seiton-staging
 *   JOB=seiton-migration-staging
 *
 *   # 1. 実行するスクリプトと入力を設定する
 *   #    Dockerfile は ENTRYPOINT を持たず CMD だけなので、args には node から指定する。
 *   #    SEITON_ORGANIZATION_ID は組織が複数ある環境では必須（staging は 2 件ある）
 *   gcloud run jobs update "$JOB" --region="$REGION" --project="$PROJECT" \
 *     --args="node,--import,tsx/esm,src/register-gcp-impersonation.ts" \
 *     --update-env-vars="TENANT_SA_EMAIL=tenant-test@seiton-agents-staging.iam.gserviceaccount.com,SCAN_GCP_PROJECT_ID=seiton-staging,SEITON_ORGANIZATION_ID=<登録先の組織 ID>"
 *
 *   # 2. 実行する
 *   gcloud run jobs execute "$JOB" --region="$REGION" --project="$PROJECT" --wait
 *
 *   # 3. 定義を戻す（--args="" でイメージの CMD に戻る）。デプロイのマイグレーションが
 *   #    このジョブを使うため、この手順は必ず実行すること。設定した環境変数はすべて消す
 *   gcloud run jobs update "$JOB" --region="$REGION" --project="$PROJECT" \
 *     --args="" \
 *     --remove-env-vars="TENANT_SA_EMAIL,SCAN_GCP_PROJECT_ID,SEITON_ORGANIZATION_ID"
 *
 * 同じ表示名の Google Cloud インテグレーションが既にあれば更新する（再実行しても増えない）。
 *
 * 環境変数:
 * - TENANT_SA_EMAIL           impersonate するテナント SA のメールアドレス（必須）
 * - SCAN_GCP_PROJECT_ID       スキャン対象の Project ID（SCAN_GCP_ORGANIZATION_ID とどちらか一方）
 * - SCAN_GCP_ORGANIZATION_ID  スキャン対象の組織 ID（数値）
 * - SEITON_ORGANIZATION_ID    登録先の seiton 組織 ID。組織が 1 つだけなら省略可
 * - INTEGRATION_DISPLAY_NAME  表示名（省略時: "Google Cloud (keyless)"）
 */
import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import { db, integrations, organizations, recordTenantServiceAccount } from '@seiton/db'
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
  const config = extractPublicIntegrationConfig(payload)

  // 手順の再実行でインテグレーションが増えないよう、同じ表示名があれば更新する
  const existing = await db.query.integrations.findFirst({
    columns: { id: true },
    where: and(
      eq(integrations.organizationId, organizationId),
      eq(integrations.type, 'gcp'),
      eq(integrations.displayName, displayName),
    ),
  })

  let integrationId: string
  if (existing) {
    await db
      .update(integrations)
      .set({ config, status: 'active', updatedAt: new Date() })
      .where(eq(integrations.id, existing.id))
    integrationId = existing.id
  } else {
    const [created] = await db
      .insert(integrations)
      .values({
        id: createId(),
        organizationId,
        type: 'gcp',
        displayName,
        config,
        status: 'active',
      })
      .returning()
    if (!created) throw new Error('integrations の INSERT に失敗しました')
    integrationId = created.id
  }

  await storeCredential({
    integrationId,
    organizationId,
    integrationType: 'gcp',
    payload,
  })

  // スキャン実行時の所有権検証（isTenantServiceAccountOwnedBy）は台帳
  // （gcp_tenant_service_accounts）を単一の真実として参照するため、ここで記録
  // しないと登録した接続のスキャンが常に拒否される。
  // 台帳は組織につき 1 行。接続ダイアログ（キーレス）で発行済みの SA がある組織で
  // 別の SA を指定して実行すると、その行を上書きして既存のキーレス接続が
  // スキャン不能になるので注意（下の警告ログでも知らせる）
  const [ledgerAccountId = '', emailDomain = ''] = serviceAccountEmail.split('@')
  const agentsProjectId = emailDomain.split('.')[0] ?? ''
  if (!ledgerAccountId || !agentsProjectId || ledgerAccountId.length > 30 || agentsProjectId.length > 30) {
    throw new Error(`テナント SA メールから台帳の記録値を導出できません: ${serviceAccountEmail}`)
  }
  await recordTenantServiceAccount({
    organizationId,
    agentsProjectId,
    accountId: ledgerAccountId,
    email: serviceAccountEmail,
    // 次に接続ダイアログでキーレスを選んだときに埋まる
    uniqueId: null,
  })

  const action = existing ? '更新しました' : '登録しました'
  console.log(`[register-gcp-impersonation] ${action}: integration=${integrationId} (${displayName})`)
  console.log(`  tenant SA : ${serviceAccountEmail}`)
  console.log(`  scan 対象 : ${scanOrganizationId ? `organization ${scanOrganizationId}` : `project ${scanProjectId}`}`)
  console.log('  台帳      : gcp_tenant_service_accounts をこの SA で上書きしました。')
  console.log('              この組織に UI で発行済みの別のテナント SA があった場合、その接続はスキャンできなくなります')
  console.log('  次の手順 : Integrations 画面からスキャンを実行して結果を確認してください')
  process.exit(0)
}

main().catch((err) => {
  console.error('[register-gcp-impersonation] 失敗しました:', err)
  process.exit(1)
})
