import { NextResponse } from 'next/server'
import { and, eq, desc, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityLocations, auditLogs, nhiLinks, RESOURCE_TYPES } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { withApiTokenNames } from '@/lib/audit-log-token-names'
import { idSchema } from '@/lib/schemas'
import { paginateInMemory, parsePageQuery } from '@/lib/pagination'

const paramsSchema = z.object({ nhiId: idSchema })

export const GET = withAuth({ params: paramsSchema }, async ({ organizationId, params, req }) => {
  const { nhiId } = params

  const pageQuery = parsePageQuery(req)
  if (pageQuery instanceof NextResponse) return pageQuery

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

  const { items: logs, pagination } = paginateInMemory(allLogs, pageQuery)

  return NextResponse.json({
    logs: await withApiTokenNames(organizationId, logs),
    hasMore: pagination.page < pagination.totalPages,
    pagination,
  })
})
