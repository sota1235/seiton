import { redirect } from 'next/navigation'
import { and, count, eq, inArray, isNotNull, ne } from 'drizzle-orm'
import { db, integrations, identityCredentials, getLatestScanLogs, onepasswordSyncTargets } from '@seiton/db'
import { hasPermission } from '@seiton/shared'
import type { UserRole } from '@seiton/shared'
import { hasCredential } from '@seiton/credentials-db/reader'
import { auth } from '@/lib/auth'
import { IntegrationCard } from './components/integration-card'
import { AvailableIntegrationsSection } from './components/available-integrations-section'

import {
  type AWSIntegrationInfo,
  type CloudflareIntegrationInfo,
  type GCPIntegrationInfo,
  type GitHubIntegrationInfo,
  type OnePasswordIntegrationInfo,
  extractAWSInfoFromConfig,
  extractCloudflareInfoFromConfig,
  extractGCPInfoFromConfig,
  extractGitHubInfoFromConfig,
  extractOnePasswordInfoFromConfig,
} from './integration-info'

export default async function IntegrationsPage() {
  const session = await auth()
  if (!session?.user?.organizationId) redirect('/login')

  const organizationId = session.user.organizationId

  const items = await db.query.integrations.findMany({
    // 切断済み（disconnected）の行は接続履歴として DB に残るが、一覧には出さない
    //（API の GET /api/integrations と同じ条件。spec-inventory-lifecycle.md §8）
    where: and(
      eq(integrations.organizationId, organizationId),
      ne(integrations.status, 'disconnected'),
    ),
    orderBy: (t, { desc }) => [desc(t.createdAt)],
  })

  const role = (session.user.role ?? 'member') as UserRole
  const canCreate = hasPermission(role, 'integration', 'create')

  // セルフインベントリの管理 Credential（「インベントリで見る」リンク用）
  const managedCredentials = items.length > 0
    ? await db.query.identityCredentials.findMany({
        columns: { id: true, managedIntegrationId: true },
        where: and(
          eq(identityCredentials.organizationId, organizationId),
          isNotNull(identityCredentials.managedIntegrationId),
          inArray(identityCredentials.managedIntegrationId, items.map((i) => i.id)),
        ),
      })
    : []
  const managedCredentialByIntegration = new Map(
    managedCredentials.map((c) => [c.managedIntegrationId, c.id]),
  )

  // 1Password の未承認候補（pending）の件数。カードの「同期対象を管理」バッジに表示する
  const onePasswordIntegrationIds = items
    .filter((i) => i.type === 'onepassword')
    .map((i) => i.id)
  const pendingCounts = onePasswordIntegrationIds.length > 0
    ? await db
        .select({
          integrationId: onepasswordSyncTargets.integrationId,
          pendingCount: count(),
        })
        .from(onepasswordSyncTargets)
        .where(and(
          eq(onepasswordSyncTargets.organizationId, organizationId),
          eq(onepasswordSyncTargets.status, 'pending'),
          inArray(onepasswordSyncTargets.integrationId, onePasswordIntegrationIds),
        ))
        .groupBy(onepasswordSyncTargets.integrationId)
    : []
  const pendingCountByIntegration = new Map(
    pendingCounts.map((row) => [row.integrationId, row.pendingCount]),
  )

  // カードに最新スキャンのステータスを表示するため、全インテグレーション分を 1 クエリで取得する
  const latestScanLogByIntegration = await getLatestScanLogs(
    organizationId,
    items.map((i) => i.id),
  )

  // 各 integration の credential 存在チェック & 表示情報取得
  const integrationData = await Promise.all(
    items.map(async (item) => {
      const hasDbCredential = await hasCredential(item.id, organizationId)
      const config = item.config as Record<string, unknown>

      let gcpInfo: GCPIntegrationInfo | null = null
      let gitHubInfo: GitHubIntegrationInfo | null = null
      let cloudflareInfo: CloudflareIntegrationInfo | null = null
      let awsInfo: AWSIntegrationInfo | null = null
      let onePasswordInfo: OnePasswordIntegrationInfo | null = null
      if (item.type === 'gcp') {
        gcpInfo = extractGCPInfoFromConfig(config)
      } else if (item.type === 'github') {
        gitHubInfo = extractGitHubInfoFromConfig(config)
      } else if (item.type === 'cloudflare') {
        cloudflareInfo = extractCloudflareInfoFromConfig(config)
      } else if (item.type === 'aws') {
        awsInfo = extractAWSInfoFromConfig(config)
      } else if (item.type === 'onepassword') {
        onePasswordInfo = extractOnePasswordInfoFromConfig(config)
      }

      const latestLog = latestScanLogByIntegration.get(item.id)
      const latestScanLog = latestLog
        ? { status: latestLog.status, startedAt: latestLog.startedAt.toISOString() }
        : null

      return { item, hasDbCredential, gcpInfo, gitHubInfo, cloudflareInfo, awsInfo, onePasswordInfo, latestScanLog }
    }),
  )

  return (
    <div className="p-4 sm:p-8 max-w-3xl">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h2 className="text-2xl font-bold">Integrations</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            外部サービスとの接続を管理します。
          </p>
        </div>
      </div>

      <div className="space-y-4">
        {items.length === 0 && (
          <p className="text-sm text-muted-foreground">まだ接続されているインテグレーションはありません。</p>
        )}
        {integrationData.map(({ item, hasDbCredential, gcpInfo, gitHubInfo, cloudflareInfo, awsInfo, onePasswordInfo, latestScanLog }) => (
          <IntegrationCard
            key={item.id}
            integration={item}
            gcpInfo={item.type === 'gcp' ? gcpInfo : null}
            gitHubInfo={item.type === 'github' ? gitHubInfo : null}
            cloudflareInfo={item.type === 'cloudflare' ? cloudflareInfo : null}
            awsInfo={item.type === 'aws' ? awsInfo : null}
            onePasswordInfo={item.type === 'onepassword' ? onePasswordInfo : null}
            onePasswordPendingCount={pendingCountByIntegration.get(item.id) ?? 0}
            hasCredential={hasDbCredential}
            managedCredentialId={managedCredentialByIntegration.get(item.id) ?? null}
            latestScanLog={latestScanLog}
          />
        ))}
      </div>

      {canCreate && <AvailableIntegrationsSection />}
    </div>
  )
}
