import { NextResponse } from 'next/server'
import { and, eq, desc, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db, identitySubstances, auditLogs, RESOURCE_TYPES } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ substanceId: idSchema })

const querySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
})

const DEFAULT_PAGE_SIZE = 20

export const GET = withAuth(async (req, ctx, { organizationId }) => {
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { substanceId } = parsedParams.data

  const { searchParams } = new URL(req.url)
  const parsedQuery = querySchema.safeParse(Object.fromEntries(searchParams))
  if (!parsedQuery.success) {
    return NextResponse.json({ error: parsedQuery.error.flatten() }, { status: 400 })
  }

  const page = parsedQuery.data.page ?? 1
  const limit = parsedQuery.data.limit ?? DEFAULT_PAGE_SIZE

  const substance = await db.query.identitySubstances.findFirst({
    where: and(
      eq(identitySubstances.id, substanceId),
      eq(identitySubstances.organizationId, organizationId),
    ),
  })

  if (!substance) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  // OR句を避けるため、2つのクエリに分けて結合する
  const [substanceLogs, linkLogs] = await Promise.all([
    db.query.auditLogs.findMany({
      where: and(
        eq(auditLogs.organizationId, organizationId),
        eq(auditLogs.resourceType, RESOURCE_TYPES.IDENTITY_SUBSTANCE),
        eq(auditLogs.resourceId, substanceId),
      ),
      orderBy: [desc(auditLogs.createdAt)],
    }),
    db.query.auditLogs.findMany({
      where: and(
        eq(auditLogs.organizationId, organizationId),
        eq(auditLogs.resourceType, RESOURCE_TYPES.NHI_LINK),
        sql`(${auditLogs.before}->>'substanceId' = ${substanceId} OR ${auditLogs.after}->>'substanceId' = ${substanceId})`,
      ),
      orderBy: [desc(auditLogs.createdAt)],
    }),
  ])
  const allLogs = [...substanceLogs, ...linkLogs]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  const totalCount = allLogs.length
  const totalPages = Math.ceil(totalCount / limit)
  const offset = (page - 1) * limit
  const logs = allLogs.slice(offset, offset + limit)

  return NextResponse.json({
    logs,
    pagination: {
      page,
      limit,
      totalCount,
      totalPages,
    },
  })
})
