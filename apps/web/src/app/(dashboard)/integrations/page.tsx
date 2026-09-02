import { redirect } from 'next/navigation'
import { and, count, eq, inArray, ne } from 'drizzle-orm'
import { db, integrations, getLatestScanLogs, onepasswordSyncTargets } from '@seiton/db'
import { hasPermission } from '@seiton/shared'
import type { UserRole } from '@seiton/shared'
import { hasCredential } from '@seiton/credentials-db/reader'
import { auth } from '@/lib/auth'
import { IntegrationList, type IntegrationListItem } from './components/integration-list'
import { AvailableIntegrationsSection } from './components/available-integrations-section'
import {
  extractAWSInfoFromConfig,
  extractCloudflareInfoFromConfig,
  extractGCPInfoFromConfig,
  extractGitHubInfoFromConfig,
  extractOnePasswordInfoFromConfig,
} from './integration-info'
import { buildIntegrationSummary, type IntegrationInfoBundle } from './integration-summary'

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
  const canScan = hasPermission(role, 'integration', 'trigger_scan')

  // 1Password の未承認候補（pending）の件数。行の要約に「同期候補 n 件」として表示する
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

  // 行に最新スキャンのステータスを表示するため、全インテグレーション分を 1 クエリで取得する
  const latestScanLogByIntegration = await getLatestScanLogs(
    organizationId,
    items.map((i) => i.id),
  )

  // 各 integration の credential 存在チェック & 要約の組み立て
  const listItems: IntegrationListItem[] = await Promise.all(
    items.map(async (item) => {
      const config = item.config as Record<string, unknown>
      const info: IntegrationInfoBundle = {
        gitHubInfo: item.type === 'github' ? extractGitHubInfoFromConfig(config) : null,
        gcpInfo: item.type === 'gcp' ? extractGCPInfoFromConfig(config) : null,
        cloudflareInfo: item.type === 'cloudflare' ? extractCloudflareInfoFromConfig(config) : null,
        awsInfo: item.type === 'aws' ? extractAWSInfoFromConfig(config) : null,
        onePasswordInfo: item.type === 'onepassword' ? extractOnePasswordInfoFromConfig(config) : null,
      }
      // AWS は AssumeRole ベースでキーを預からないため、認証情報の有無を表示しない
      const usesStoredCredential = item.type !== 'aws'
      const hasDbCredential = usesStoredCredential
        ? await hasCredential(item.id, organizationId)
        : false
      const latestLog = latestScanLogByIntegration.get(item.id)

      return {
        id: item.id,
        type: item.type,
        status: item.status,
        displayName: item.displayName,
        updatedAt: item.updatedAt.toISOString(),
        lastScannedAt: item.lastScannedAt?.toISOString() ?? null,
        summary: buildIntegrationSummary(item.type, info, {
          onePasswordPendingCount: pendingCountByIntegration.get(item.id) ?? 0,
        }),
        usesStoredCredential,
        hasCredential: hasDbCredential,
        latestScanLog: latestLog
          ? { status: latestLog.status, startedAt: latestLog.startedAt.toISOString() }
          : null,
      }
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
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">まだ接続されているインテグレーションはありません。</p>
        ) : (
          <IntegrationList items={listItems} canScan={canScan} />
        )}
      </div>

      {canCreate && <AvailableIntegrationsSection />}
    </div>
  )
}
