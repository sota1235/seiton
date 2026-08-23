import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getScanLogDetail } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ id: idSchema, logId: idSchema })

/**
 * スキャン 1 実行の詳細（entries 含む）。閲覧は admin のみ（docs/spec-scan-logs.md）。
 */
export const GET = withAuth(async (_req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'integration', 'view_scan_logs')
  if (forbidden) return forbidden

  const { organizationId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { id, logId } = parsed.data

  // サービス層が organization_id / integration_id でスコープするため、
  // 他組織・他インテグレーションのログは 404 になる
  const detail = await getScanLogDetail({
    organizationId,
    integrationId: id,
    scanLogId: logId,
  })

  if (!detail) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  return NextResponse.json(detail)
})
