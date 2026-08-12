import { NextResponse } from 'next/server'
import { and, eq, desc, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db, notes, auditLogs, RESOURCE_TYPES } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ noteId: idSchema })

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
  const { noteId } = parsedParams.data

  const { searchParams } = new URL(req.url)
  const parsedQuery = querySchema.safeParse(Object.fromEntries(searchParams))
  if (!parsedQuery.success) {
    return NextResponse.json({ error: parsedQuery.error.flatten() }, { status: 400 })
  }

  const page = parsedQuery.data.page ?? 1
  const limit = parsedQuery.data.limit ?? DEFAULT_PAGE_SIZE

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
      limit,
      offset: (page - 1) * limit,
    }),
  ])

  const totalCount = countRows[0]?.count ?? 0

  return NextResponse.json({
    logs,
    pagination: {
      page,
      limit,
      totalCount,
      totalPages: Math.ceil(totalCount / limit),
    },
  })
})
