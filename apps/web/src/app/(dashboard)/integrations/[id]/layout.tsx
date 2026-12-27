import { and, count, eq } from 'drizzle-orm'
import { db, getLatestScanLogs, onepasswordSyncTargets } from '@seiton/db'
import { hasPermission, isScannableIntegrationType } from '@seiton/shared'
import { BackLink } from '@/components/back-link'
import { Page } from '@/components/ui/page'
import { extractIntegrationInfo } from '../integration-info'
import { IntegrationHeader } from './components/integration-header'
import { IntegrationScanProvider } from './components/integration-scan-provider'
import { IntegrationTabs } from './components/integration-tabs'
import { loadIntegrationRouteContext } from './load-integration'

/**
 * インテグレーション詳細の共通枠。ヘッダー（名前・最終スキャン・日常操作）とタブを描画し、
 * 概要（page.tsx）・スキャン履歴（scan-logs/page.tsx）を children として受ける
 */
export default async function IntegrationDetailLayout({
  params,
  children,
}: {
  params: Promise<{ id: string }>
  children: React.ReactNode
}) {
  const { organizationId, integration, role } = await loadIntegrationRouteContext(params)

  // Issue 用の接続にはスキャンがなく、詳細は概要だけになる
  const isScannable = isScannableIntegrationType(integration.type)
  const canScan = isScannable && hasPermission(role, 'integration', 'trigger_scan')
  const canUpdate = hasPermission(role, 'integration', 'update')
  const canViewScanLogs = hasPermission(role, 'integration', 'view_scan_logs')

  const [latestScanLogByIntegration, pendingCount] = await Promise.all([
    getLatestScanLogs(organizationId, [integration.id]),
    integration.type === 'onepassword'
      ? db
          .select({ value: count() })
          .from(onepasswordSyncTargets)
          .where(and(
            eq(onepasswordSyncTargets.organizationId, organizationId),
            eq(onepasswordSyncTargets.integrationId, integration.id),
            eq(onepasswordSyncTargets.status, 'pending'),
          ))
          .then((rows) => rows[0]?.value ?? 0)
      : Promise.resolve(0),
  ])
  const latestLog = latestScanLogByIntegration.get(integration.id)
  const latestScanLog = latestLog
    ? { status: latestLog.status, startedAt: latestLog.startedAt.toISOString() }
    : null

  const { onePasswordInfo } = extractIntegrationInfo(
    integration.type,
    integration.config as Record<string, unknown>,
  )

  return (
    <IntegrationScanProvider
      integrationId={integration.id}
      updatedAt={integration.updatedAt.toISOString()}
      lastScannedAt={integration.lastScannedAt?.toISOString() ?? null}
    >
      <Page>
        <BackLink path="/integrations">Integrations に戻る</BackLink>
        <div className="mb-6 space-y-4">
          <IntegrationHeader
            integration={{
              id: integration.id,
              type: integration.type,
              status: integration.status,
              displayName: integration.displayName,
              lastScannedAt: integration.lastScannedAt?.toISOString() ?? null,
            }}
            latestScanLog={latestScanLog}
            onePasswordInfo={onePasswordInfo}
            onePasswordPendingCount={pendingCount}
            canScan={canScan}
            canUpdate={canUpdate}
            canViewScanLogs={canViewScanLogs}
          />
          {isScannable && <IntegrationTabs integrationId={integration.id} canViewScanLogs={canViewScanLogs} />}
        </div>
        {children}
      </Page>
    </IntegrationScanProvider>
  )
}
