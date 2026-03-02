import { NextResponse } from 'next/server'
import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { db, inboxItems } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

const querySchema = z.object({
  type: z.string().max(50).optional(),
  status: z.string().max(50).optional(),
  severity: z.string().max(50).optional(),
})

export const GET = withAuth(async (req, _ctx, { organizationId }) => {
  const { searchParams } = new URL(req.url)
  const parsed = querySchema.safeParse(Object.fromEntries(searchParams))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { type, status, severity } = parsed.data

  const conditions = [eq(inboxItems.organizationId, organizationId)]

  if (type) {
    const types = type.split(',').filter((v): v is string => Boolean(v))
    if (types.length === 1) {
      conditions.push(inArray(inboxItems.type, types))
    } else if (types.length > 1) {
      conditions.push(inArray(inboxItems.type, types))
    }
  }

  if (status) {
    const statuses = status.split(',').filter((v): v is string => Boolean(v))
    if (statuses.length > 0) {
      conditions.push(inArray(inboxItems.status, statuses))
    }
  } else {
    // デフォルトは open と in_progress のみ表示
    conditions.push(inArray(inboxItems.status, ['open', 'in_progress']))
  }

  if (severity) {
    const severities = severity.split(',').filter((v): v is string => Boolean(v))
    if (severities.length > 0) {
      conditions.push(inArray(inboxItems.severity, severities))
    }
  }

  const items = await db.query.inboxItems.findMany({
    where: and(...conditions),
    orderBy: (t, { desc }) => [desc(t.createdAt)],
  })

  return NextResponse.json({ items })
})
