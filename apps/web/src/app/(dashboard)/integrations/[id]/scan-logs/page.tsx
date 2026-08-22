import { notFound, redirect } from 'next/navigation'
import NextLink from 'next/link'
import { and, eq } from 'drizzle-orm'
import { db, integrations, listScanLogs } from '@seiton/db'
import { hasPermission } from '@seiton/shared'
import type { UserRole } from '@seiton/shared'
import { auth } from '@/lib/auth'
import { DocsLink } from '@/components/docs-link'
import { encodeScanLogCursor } from '@/lib/scan-log-cursor'
import { ScanLogList, type ScanLogListItem } from './components/scan-log-list'

const INITIAL_LIMIT = 20

const TYPE_LABELS: Record<string, string> = {
  github: 'GitHub',
  gcp: 'Google Cloud',
  aws: 'AWS',
}

export default async function ScanLogsPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const session = await auth()
  if (!session?.user?.organizationId) redirect('/login')

  const organizationId = session.user.organizationId
  const role = (session.user.role ?? 'member') as UserRole

  // スキャン履歴の閲覧は admin のみ（docs/spec-scan-logs.md）
  if (!hasPermission(role, 'integration', 'view_scan_logs')) redirect('/integrations')

  const { id } = await params

  const integration = await db.query.integrations.findFirst({
    where: and(
      eq(integrations.id, id),
      eq(integrations.organizationId, organizationId),
    ),
  })

  if (!integration) notFound()

  const { items, nextCursor } = await listScanLogs({
    organizationId,
    integrationId: id,
    limit: INITIAL_LIMIT,
  })

  const initialItems: ScanLogListItem[] = items.map((item) => ({
    id: item.id,
    status: item.status,
    trigger: item.trigger,
    triggeredByName: item.triggeredByName,
    locationsFound: item.locationsFound,
    locationsNew: item.locationsNew,
    locationsUpdated: item.locationsUpdated,
    locationsDeleted: item.locationsDeleted,
    errorMessage: item.errorMessage,
    startedAt: item.startedAt.toISOString(),
    finishedAt: item.finishedAt?.toISOString() ?? null,
  }))

  return (
    <div className="p-4 sm:p-8 max-w-5xl">
      <div className="mb-8">
        <NextLink href="/integrations" className="text-xs text-blue-600 hover:underline">
          ← Integrations に戻る
        </NextLink>
        <h2 className="mt-2 text-2xl font-bold">スキャン履歴</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {integration.displayName}（{TYPE_LABELS[integration.type] ?? integration.type}）のスキャン実行履歴。履歴は 90 日間保持されます。
        </p>
        <div className="mt-2">
          <DocsLink slug="integrations/scan-logs" label="スキャン履歴の見方" />
        </div>
      </div>

      <ScanLogList
        integrationId={id}
        initialItems={initialItems}
        initialNextCursor={nextCursor ? encodeScanLogCursor(nextCursor) : null}
      />
    </div>
  )
}
