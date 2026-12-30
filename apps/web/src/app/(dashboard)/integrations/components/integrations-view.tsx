import NextLink from 'next/link'
import { redirect } from 'next/navigation'
import { and, count, eq, inArray, ne } from 'drizzle-orm'
import { db, integrations, getLatestScanLogs, onepasswordSyncTargets } from '@seiton/db'
import {
  ISSUE_INTEGRATION_TYPE,
  SCANNABLE_INTEGRATION_TYPES,
  awsExternalIdForOrganization,
  hasPermission,
} from '@seiton/shared'
import { hasCredential } from '@seiton/credentials-db/reader'
import { buttonClass } from '@/components/ui/button'
import { Page, PageHeader } from '@/components/ui/page'
import { auth } from '@/lib/auth'
import { loadCurrentRole } from '@/lib/current-role'
import { isKeylessAnthropicEnabled } from '@/lib/gcp-tenant-provisioning'
import { IntegrationList, type IntegrationListItem } from './integration-list'
import { AvailableIntegrationsSection } from './available-integrations-section'
import { IntegrationsTabs, type IntegrationsTab } from './integrations-tabs'
import { extractIntegrationInfo } from '../integration-info'
import { buildIntegrationSummary, usesStoredCredential } from '../integration-summary'

/** 接続の一覧。スキャンする接続と Issue 用の接続は用途が違うため、タブ（ルート）を分ける */
export async function IntegrationsView({ tab }: { tab: Exclude<IntegrationsTab, 'extension'> }) {
  const session = await auth()
  if (!session?.user?.organizationId || !session.user.id) redirect('/login')

  const organizationId = session.user.organizationId

  const items = await db.query.integrations.findMany({
    // 切断済み（disconnected）の行は接続履歴として DB に残るが、一覧には出さない
    //（API の GET /api/integrations と同じ条件。spec-inventory-lifecycle.md §8）
    where: and(
      eq(integrations.organizationId, organizationId),
      ne(integrations.status, 'disconnected'),
      tab === 'issues'
        ? eq(integrations.type, ISSUE_INTEGRATION_TYPE)
        : ne(integrations.type, ISSUE_INTEGRATION_TYPE),
    ),
    orderBy: (t, { desc }) => [desc(t.createdAt)],
  })

  // 詳細ページと同じく DB の最新ロールで判定する（降格した admin に操作を出さない）
  const role = await loadCurrentRole(session.user.id)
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
      const info = extractIntegrationInfo(item.type, item.config as Record<string, unknown>)
      // キーを預からない種別（AWS）では credentials DB を引かない
      const hasDbCredential = usesStoredCredential(item.type)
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
        hasCredential: hasDbCredential,
        latestScanLog: latestLog
          ? { status: latestLog.status, startedAt: latestLog.startedAt.toISOString() }
          : null,
      }
    }),
  )

  // Issue 用の接続は 1 組織に 1 つのため、接続済みなら候補に出さない
  const availableTypes =
    tab === 'scan' ? SCANNABLE_INTEGRATION_TYPES : items.length === 0 ? [ISSUE_INTEGRATION_TYPE] as const : []

  return (
    <Page>
      <PageHeader
        title="Integrations"
        actions={hasPermission(role, 'integration', 'view_history') && (
          <NextLink href="/integrations/history" className={buttonClass()}>変更履歴</NextLink>
        )}
      />
      <IntegrationsTabs current={tab} />

      <div className="space-y-4">
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">まだ接続されているインテグレーションはありません。</p>
        ) : (
          <IntegrationList items={listItems} canScan={canScan} />
        )}
      </div>

      {canCreate && availableTypes.length > 0 && (
        <AvailableIntegrationsSection
          awsExternalId={awsExternalIdForOrganization(organizationId)}
          types={availableTypes}
          anthropicKeylessEnabled={isKeylessAnthropicEnabled()}
        />
      )}
    </Page>
  )
}
