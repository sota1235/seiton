import { notFound, redirect } from 'next/navigation'
import NextLink from 'next/link'
import { and, eq } from 'drizzle-orm'
import { db, integrations, users, listScanLogs } from '@seiton/db'
import { hasPermission } from '@seiton/shared'
import { auth } from '@/lib/auth'
import { DocsLink } from '@/components/docs-link'
import { IntegrationIcon } from '@/components/icons'
import { encodeScanLogCursor } from '@/lib/scan-log-cursor'
import { INTEGRATION_TYPE_LABELS } from '@/lib/integration-types'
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

  // admin 限定のデータを返すページのため、セッション（JWT）の role ではなく
  // API（withAuth）と同じく DB の最新の role で判定する（降格の即時反映）
  const dbUser = await db.query.users.findFirst({
    where: eq(users.id, session.user.id),
    columns: { role: true },
  })
  const role = dbUser?.role ?? 'member'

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

  // Date を ISO 文字列にするだけの変換。新しいフィールドはそのままクライアントへ渡る
  // （一覧 API のレスポンスと同じ形になる）
  const initialItems: ScanLogListItem[] = items.map((item) => ({
    ...item,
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
          {/* 文全体を通常のインラインテキストのままにする（inline-flex で括ると長い名前が折り返せない） */}
          <IntegrationIcon type={integration.type} className="w-4 h-4 inline-block align-text-bottom mr-1.5" />
          {integration.displayName}（{INTEGRATION_TYPE_LABELS[integration.type] ?? integration.type}）のスキャン実行履歴。履歴は 90 日間保持されます。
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
