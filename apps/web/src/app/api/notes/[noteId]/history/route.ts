import { NextResponse } from 'next/server'
import { and, eq, desc, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db, notes, auditLogs, RESOURCE_TYPES } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { withApiTokenNames } from '@/lib/audit-log-token-names'
import { idSchema } from '@/lib/schemas'
import { paginationOf, parsePageQuery } from '@/lib/pagination'

const paramsSchema = z.object({ noteId: idSchema })

export const GET = withAuth({ params: paramsSchema }, async ({ organizationId, params, req }) => {
  const { noteId } = params

  const pageQuery = parsePageQuery(req)
  if (pageQuery instanceof NextResponse) return pageQuery

  const note = await db.query.notes.findFirst({
    columns: { id: true },
    where: and(eq(notes.id, noteId), eq(notes.organizationId, organizationId)),
  })

  if (!note) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  const whereClause = and(
    eq(auditLogs.organizationId, organizationId),
    eq(auditLogs.resourceType, RESOURCE_TYPES.NOTE),
    eq(auditLogs.resourceId, noteId),
  )

  const [countRows, logs] = await Promise.all([
    db.select({ count: sql<number>`count(*)::int` }).from(auditLogs).where(whereClause),
    db.query.auditLogs.findMany({
      where: whereClause,
      orderBy: [desc(auditLogs.createdAt)],
      limit: pageQuery.limit,
      offset: (pageQuery.page - 1) * pageQuery.limit,
    }),
  ])

  return NextResponse.json({
    logs: await withApiTokenNames(organizationId, logs),
    pagination: paginationOf(pageQuery, countRows[0]?.count ?? 0),
  })
})
