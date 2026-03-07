import { NextResponse } from 'next/server'
import { and, eq, desc, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityLocations, auditLogs, nhiLinks, RESOURCE_TYPES } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ nhiId: idSchema })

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
  const { nhiId } = parsedParams.data

  const { searchParams } = new URL(req.url)
  const parsedQuery = querySchema.safeParse(Object.fromEntries(searchParams))
  if (!parsedQuery.success) {
    return NextResponse.json({ error: parsedQuery.error.flatten() }, { status: 400 })
  }

  const page = parsedQuery.data.page ?? 1
  const limit = parsedQuery.data.limit ?? DEFAULT_PAGE_SIZE

  const location = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, nhiId),
      eq(identityLocations.organizationId, organizationId),
    ),
  })

  if (!location) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  // 紐付く credentialId を取得
  const links = await db.query.nhiLinks.findMany({
    where: eq(nhiLinks.locationId, nhiId),
  })
  const credentialIds = links.map((l) => l.credentialId)

  // OR句を避けるため、リソースタイプごとに個別クエリを実行して結合する
  const baseWhere = eq(auditLogs.organizationId, organizationId)

  const queries: Promise<(typeof auditLogs.$inferSelect)[]>[] = [
    // Location 自体の監査ログ
    db.query.auditLogs.findMany({
      where: and(
        baseWhere,
        eq(auditLogs.resourceType, RESOURCE_TYPES.IDENTITY_LOCATION),
        eq(auditLogs.resourceId, nhiId),
      ),
      orderBy: [desc(auditLogs.createdAt)],
    }),
  ]

  // 紐付く Credential の監査ログ
  if (credentialIds.length > 0) {
    queries.push(
      db.query.auditLogs.findMany({
        where: and(
          baseWhere,
          eq(auditLogs.resourceType, RESOURCE_TYPES.IDENTITY_CREDENTIAL),
          inArray(auditLogs.resourceId, credentialIds),
        ),
        orderBy: [desc(auditLogs.createdAt)],
      }),
    )
  }

  const results = await Promise.all(queries)
  const allLogs = results
    .flat()
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  const totalCount = allLogs.length
  const totalPages = Math.ceil(totalCount / limit)
  const offset = (page - 1) * limit
  const logs = allLogs.slice(offset, offset + limit)
  const hasMore = offset + limit < totalCount

  return NextResponse.json({
    logs,
    hasMore,
    pagination: {
      page,
      limit,
      totalCount,
      totalPages,
    },
  })
})
