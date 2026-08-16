import { and, eq } from 'drizzle-orm'
import {
  db,
  identityCredentials,
  autoActivateForIntegration,
  syncManagedInventory,
  isManagedInventoryTarget,
} from '@seiton/db'
import { readCredential } from '@seiton/credentials-db/reader'
import { extractServiceAccountKeyId } from '@seiton/shared'

/**
 * 既存インテグレーションへのセルフインベントリ（管理レコード）のバックフィル
 * （spec-integration-credential-self-management.md §11）。
 *
 * identifier_hint（キー ID）は保存済み認証情報を復号しないと取れないため、
 * credentials DB を復号できるこのジョブで実行する。hint なしで管理 Credential を
 * 新規作成すると、スキャナが既に作成した同一キーの行と二重登録になるため、
 * 復号 → hint 計算 → 採用ロジック（syncManagedInventory）の経路を必ず通す。
 *
 * 冪等: 同期済みのインテグレーションは syncManagedInventory が自己修復（no-op）に
 * 収束するため、デプロイごとに実行してよい。
 * github（環境変数ベース）は web の起動時同期が担うため対象外。
 */
export async function backfillManagedInventory(): Promise<void> {
  const allIntegrations = await db.query.integrations.findMany()

  let synced = 0
  let skipped = 0

  for (const integration of allIntegrations) {
    if (!isManagedInventoryTarget(integration.type) || integration.type === 'github') {
      skipped++
      continue
    }

    // hint まで揃った管理 Credential が既にあれば、復号をスキップする
    const existingManaged = await db.query.identityCredentials.findFirst({
      columns: { id: true, identifierHint: true },
      where: and(
        eq(identityCredentials.managedIntegrationId, integration.id),
        eq(identityCredentials.organizationId, integration.organizationId),
      ),
    })
    if (existingManaged?.identifierHint) {
      skipped++
      continue
    }

    const payload = await readCredential(integration.id, integration.organizationId)
    if (!payload || payload.type !== 'gcp') {
      // 認証情報が未設定のインテグレーションは対象外（設定時に §5.2 の自己修復で生成される）
      skipped++
      continue
    }

    // 接続時と同じ前提を揃える（対象サービスのプリセット有効化）
    await autoActivateForIntegration(integration.organizationId, integration.type, {
      actorType: 'system',
      actorId: null,
    })

    const result = await syncManagedInventory({
      organizationId: integration.organizationId,
      integrationId: integration.id,
      integrationType: integration.type,
      integrationDisplayName: integration.displayName,
      identifierHint: extractServiceAccountKeyId(payload.serviceAccountKeyJson),
      credentialConfigUrl: payload.projectId
        ? `https://console.cloud.google.com/iam-admin/serviceaccounts?project=${encodeURIComponent(payload.projectId)}`
        : null,
      userId: null,
      userEmail: null,
      actorType: 'system',
      actorId: null,
    })

    if (result) {
      synced++
      console.log(
        `[backfill-managed-inventory] ${integration.type} integration ${integration.id}: ${result.outcome} (credential=${result.credentialId})`,
      )
    } else {
      skipped++
    }
  }

  console.log(`[backfill-managed-inventory] done: synced=${synced} skipped=${skipped}`)
}
