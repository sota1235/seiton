import { notFound, redirect } from 'next/navigation'
import { listScanLogs } from '@seiton/db'
import { hasPermission } from '@seiton/shared'
import { auth } from '@/lib/auth'
import { DocsLink } from '@/components/docs-link'
import { encodeScanLogCursor } from '@/lib/scan-log-cursor'
import { loadCurrentRole, loadIntegration } from '../load-integration'
import { ScanLogList, type ScanLogListItem } from './components/scan-log-list'

const INITIAL_LIMIT = 20

export default async function ScanLogsPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const session = await auth()
  if (!session?.user?.organizationId || !session.user.id) redirect('/login')

  const organizationId = session.user.organizationId
  const { id } = await params

  // admin 限定のデータを返すページのため、セッション（JWT）の role ではなく
  // API（withAuth）と同じく DB の最新の role で判定する（降格の即時反映）
  const [integration, role] = await Promise.all([
    loadIntegration(organizationId, id),
    loadCurrentRole(session.user.id),
  ])
  if (!integration) notFound()

  // スキャン履歴の閲覧は admin のみ（docs/spec-scan-logs.md）
  if (!hasPermission(role, 'integration', 'view_scan_logs')) redirect(`/integrations/${id}`)

  const { items, nextCursor } = await listScanLogs({
    organizationId,
    integrationId: id,
    limit: INITIAL_LIMIT,
  })

  // Date を ISO 文字列にするだけの変換。新しいフィールドはそのままクライアントへ渡る
  // （一覧 API のレスポンスと同じ形になる）
  const initialItems: ScanLogListItem[] = items.map((item) => ({
    ...item,
    startedAt: item.startedAt.toISOString(),
    finishedAt: item.finishedAt?.toISOString() ?? null,
  }))

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-semibold">スキャン履歴</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          スキャン実行履歴。履歴は 90 日間保持されます。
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
