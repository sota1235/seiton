import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, integrations, listIntegrationHistory } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { withAuditLogNames } from '@/lib/audit-log-names'
import { paginationOf, parsePageQuery } from '@/lib/pagination'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ id: idSchema })

/** 1 つの接続の変更履歴。切断済みでも、行が残っていれば返す */
export const GET = withAuth(
  { permission: ['integration', 'view_history'], params: paramsSchema },
  async ({ organizationId, params, req }) => {
    const pageQuery = parsePageQuery(req)
    if (pageQuery instanceof NextResponse) return pageQuery

    const integration = await db.query.integrations.findFirst({
      columns: { id: true },
      where: and(eq(integrations.id, params.id), eq(integrations.organizationId, organizationId)),
    })
    if (!integration) {
      return NextResponse.json({ error: 'Not Found' }, { status: 404 })
    }

    const { logs, totalCount } = await listIntegrationHistory({ organizationId, integrationId: params.id, ...pageQuery })
    return NextResponse.json({
      logs: await withAuditLogNames(organizationId, logs),
      pagination: paginationOf(pageQuery, totalCount),
    })
  },
)
