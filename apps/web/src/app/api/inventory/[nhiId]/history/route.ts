import { NextResponse } from 'next/server'
import { and, eq, or, desc } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityLocations, auditLogs, nhiLinks, RESOURCE_TYPES } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ nhiId: idSchema })

export const GET = withAuth(async (_req, ctx, { organizationId }) => {
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { nhiId } = parsedParams.data

  const location = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, nhiId),
      eq(identityLocations.organizationId, organizationId),
    ),
  })

  if (!location) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  // 紐付く substanceId を取得
  const links = await db.query.nhiLinks.findMany({
    where: eq(nhiLinks.locationId, nhiId),
  })
  const substanceIds = links.map((l) => l.substanceId)

  // locationId または substanceId で audit_logs を検索
  const resourceConditions = [
    and(
      eq(auditLogs.resourceType, RESOURCE_TYPES.IDENTITY_LOCATION),
      eq(auditLogs.resourceId, nhiId),
    ),
    ...substanceIds.map((sid) =>
      and(
        eq(auditLogs.resourceType, RESOURCE_TYPES.IDENTITY_SUBSTANCE),
        eq(auditLogs.resourceId, sid),
      ),
    ),
  ]

  const logs = await db.query.auditLogs.findMany({
    where: and(
      eq(auditLogs.organizationId, organizationId),
      or(...resourceConditions),
    ),
    orderBy: [desc(auditLogs.createdAt)],
  })

  return NextResponse.json({ logs })
})
