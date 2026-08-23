import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, integrations, listScanLogs } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema } from '@/lib/schemas'
import { decodeScanLogCursor, encodeScanLogCursor } from '@/lib/scan-log-cursor'

const paramsSchema = z.object({ id: idSchema })

const DEFAULT_LIMIT = 20
const limitSchema = z.coerce.number().int().min(1).max(50).default(DEFAULT_LIMIT)

/**
 * スキャン履歴一覧（entries は含まない）。閲覧は admin のみ（docs/spec-scan-logs.md）。
 */
export const GET = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'integration', 'view_scan_logs')
  if (forbidden) return forbidden

  const { organizationId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { id } = parsed.data

  const integration = await db.query.integrations.findFirst({
    where: and(
      eq(integrations.id, id),
      eq(integrations.organizationId, organizationId),
    ),
  })

  if (!integration) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  const url = new URL(req.url)
  const limitParsed = limitSchema.safeParse(url.searchParams.get('limit') ?? undefined)
  if (!limitParsed.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  const cursorParam = url.searchParams.get('cursor')
  const cursor = cursorParam ? decodeScanLogCursor(cursorParam) : null
  if (cursorParam && !cursor) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  const { items, nextCursor } = await listScanLogs({
    organizationId,
    integrationId: id,
    limit: limitParsed.data,
    cursor,
  })

  return NextResponse.json({
    items,
    nextCursor: nextCursor ? encodeScanLogCursor(nextCursor) : null,
  })
})
