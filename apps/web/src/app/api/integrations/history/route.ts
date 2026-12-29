import { NextResponse } from 'next/server'
import { listIntegrationHistory } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { withAuditLogNames } from '@/lib/audit-log-names'
import { paginationOf, parsePageQuery } from '@/lib/pagination'

/** 組織のすべての接続の変更履歴。関連データも削除して切断した接続の分は、ここでしか見られない */
export const GET = withAuth(
  { permission: ['integration', 'view_history'] },
  async ({ organizationId, req }) => {
    const pageQuery = parsePageQuery(req)
    if (pageQuery instanceof NextResponse) return pageQuery

    const { logs, totalCount } = await listIntegrationHistory({ organizationId, ...pageQuery })
    return NextResponse.json({
      logs: await withAuditLogNames(organizationId, logs),
      pagination: paginationOf(pageQuery, totalCount),
    })
  },
)
