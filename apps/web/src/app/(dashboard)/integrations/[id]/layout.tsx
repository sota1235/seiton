import { notFound, redirect } from 'next/navigation'
import NextLink from 'next/link'
import { and, count, eq } from 'drizzle-orm'
import { db, getLatestScanLogs, onepasswordSyncTargets } from '@seiton/db'
import { hasPermission } from '@seiton/shared'
import { auth } from '@/lib/auth'
import { extractOnePasswordInfoFromConfig } from '../integration-info'
import { IntegrationHeader } from './components/integration-header'
import { IntegrationTabs } from './components/integration-tabs'
import { loadCurrentRole, loadIntegration } from './load-integration'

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
  const session = await auth()
  if (!session?.user?.organizationId || !session.user.id) redirect('/login')

  const organizationId = session.user.organizationId
  const { id } = await params

  const [integration, role] = await Promise.all([
    loadIntegration(organizationId, id),
    loadCurrentRole(session.user.id),
  ])
  if (!integration) notFound()

  const canScan = hasPermission(role, 'integration', 'trigger_scan')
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

  const onePasswordInfo = integration.type === 'onepassword'
    ? extractOnePasswordInfoFromConfig(integration.config as Record<string, unknown>)
    : null

  return (
    <div className="p-4 sm:p-8 max-w-4xl space-y-6">
      <div className="space-y-4">
        <NextLink href="/integrations" className="text-xs text-blue-600 hover:underline">
          ← Integrations に戻る
        </NextLink>
        <IntegrationHeader
          integration={{
            id: integration.id,
            type: integration.type,
            status: integration.status,
            displayName: integration.displayName,
            updatedAt: integration.updatedAt.toISOString(),
            lastScannedAt: integration.lastScannedAt?.toISOString() ?? null,
          }}
          latestScanLog={latestScanLog}
          onePasswordInfo={onePasswordInfo}
          onePasswordPendingCount={pendingCount}
          canScan={canScan}
          canUpdate={canUpdate}
          canViewScanLogs={canViewScanLogs}
        />
        <IntegrationTabs integrationId={integration.id} canViewScanLogs={canViewScanLogs} />
      </div>
      {children}
    </div>
  )
}
