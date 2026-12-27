import { redirect } from 'next/navigation'
import { listScanLogs } from '@seiton/db'
import { hasPermission } from '@seiton/shared'
import { DocsLink } from '@/components/docs-link'
import { encodeScanLogCursor } from '@/lib/scan-log-cursor'
import { loadIntegrationRouteContext } from '../load-integration'
import { ScanLogList, type ScanLogListItem } from './components/scan-log-list'

const INITIAL_LIMIT = 20

export default async function ScanLogsPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { organizationId, integration, role } = await loadIntegrationRouteContext(params)

  // スキャン履歴の閲覧は admin のみ（docs/specs/spec-scan-logs.md）
  if (!hasPermission(role, 'integration', 'view_scan_logs')) redirect(`/integrations/${integration.id}`)

  const { items, nextCursor } = await listScanLogs({
    organizationId,
    integrationId: integration.id,
    limit: INITIAL_LIMIT,
  })

  // Date を ISO 文字列にするだけの変換。新しいフィールドはそのままクライアントへ渡る
  // （一覧 API のレスポンスと同じ形になる）
  const initialItems: ScanLogListItem[] = items.map((item) => ({
    ...item,
    startedAt: item.startedAt.toISOString(),
    finishedAt: item.finishedAt?.toISOString() ?? null,
  }))

  // ヘッダーの「スキャン実行」が router.refresh() で再描画したとき、ScanLogList は
  // 初期値を state に持つため props の更新だけでは追随しない。最新の実行（id と状態）が
  // 変わったら再マウントして、開始した実行が履歴の先頭に現れるようにする
  const latest = initialItems[0]
  const listKey = latest ? `${latest.id}:${latest.status}` : 'empty'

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
        key={listKey}
        integrationId={integration.id}
        initialItems={initialItems}
        initialNextCursor={nextCursor ? encodeScanLogCursor(nextCursor) : null}
      />
    </div>
  )
}
