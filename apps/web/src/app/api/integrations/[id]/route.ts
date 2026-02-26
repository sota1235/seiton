import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db, integrations } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

export const DELETE = withAuth(async (_req, ctx, { organizationId }) => {
  const { id } = await ctx.params
  if (!id) return NextResponse.json({ error: 'Bad Request' }, { status: 400 })

  const [deleted] = await db
    .delete(integrations)
    .where(and(eq(integrations.id, id), eq(integrations.organizationId, organizationId)))
    .returning()

  if (!deleted) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  return new NextResponse(null, { status: 204 })
})
