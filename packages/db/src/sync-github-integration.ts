import { eq, and } from 'drizzle-orm'
import { getGitHubConfig } from '@seiton/shared'
import { githubPrivateKeyFingerprint } from '@seiton/shared/github-private-key'
import { db } from './index'
import { integrations } from './schema/index'
import { syncManagedInventory } from './services/managed-inventory-service'

function buildIntegrationId(installationId: number): string {
  return `github-${installationId}`
}

/**
 * 環境変数ベースの GitHub 連携をアプリ起動時に integrations テーブルへ同期する。
 *
 * NOTE: 現状この関数の呼び出し元は存在しない（apps/web の instrumentation は noop）。
 * GitHub 連携は UI からの接続（POST /api/integrations）が実運用の経路であり、
 * セルフインベントリ（管理レコード）も UI 接続時の同期とバックフィル
 * （jobs/migration/backfill-managed-inventory）でカバーされる。
 * この関数を配線する場合、末尾の管理レコード同期も一緒に有効になる。
 */
export async function syncGitHubIntegration(organizationId: string): Promise<void> {
  const config = getGitHubConfig()

  if (!config) {
    // 環境変数が未設定の場合、既存の GitHub integration を disconnected にする
    const existing = await db.query.integrations.findFirst({
      where: and(
        eq(integrations.organizationId, organizationId),
        eq(integrations.type, 'github'),
      ),
    })

    if (existing && existing.status !== 'disconnected') {
      await db
        .update(integrations)
        .set({ status: 'disconnected', updatedAt: new Date() })
        .where(eq(integrations.id, existing.id))
    }
    return
  }

  const integrationId = buildIntegrationId(config.installationId)
  const integrationConfig = { installationId: config.installationId }

  const existing = await db.query.integrations.findFirst({
    where: eq(integrations.id, integrationId),
  })

  if (existing) {
    await db
      .update(integrations)
      .set({
        config: integrationConfig,
        status: 'active',
        updatedAt: new Date(),
      })
      .where(eq(integrations.id, integrationId))
  } else {
    await db.insert(integrations).values({
      id: integrationId,
      organizationId,
      type: 'github',
      displayName: 'GitHub',
      config: integrationConfig,
      status: 'active',
    })
  }

  // 預かっている GitHub App 秘密鍵を表す管理レコード（Credential / Location / システムノート）
  // を同期する。フィンガープリントが前回と異なればローテーションとして反映される
  // （spec-integration-credential-self-management.md §5.5）。
  // 同期の失敗で起動を妨げない（次回起動時の自己修復パスで収束する）
  try {
    await syncManagedInventory({
      organizationId,
      integrationId,
      integrationType: 'github',
      integrationDisplayName: existing?.displayName ?? 'GitHub',
      identifierHint: githubPrivateKeyFingerprint(config.privateKey),
      credentialConfigUrl: 'https://github.com/settings/apps',
      userId: null,
      userEmail: null,
      actorType: 'system',
      actorId: null,
    })
  } catch (err) {
    console.error('[sync-github-integration] 管理レコードの同期に失敗しました', err)
  }
}
