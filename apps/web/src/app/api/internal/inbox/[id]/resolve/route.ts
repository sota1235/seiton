import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, inboxItems, risks } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'

const paramsSchema = z.object({ id: z.string().min(1) })

export const POST = withInternalAuth(async (_req, ctx, { organizationId }) => {
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { id } = parsedParams.data

  const existing = await db.query.inboxItems.findFirst({
    where: and(eq(inboxItems.id, id), eq(inboxItems.organizationId, organizationId)),
  })

  if (!existing) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  const now = new Date()

  const [updated] = await db
    .update(inboxItems)
    .set({ status: 'resolved', resolvedAt: now, updatedAt: now })
    .where(and(eq(inboxItems.id, id), eq(inboxItems.organizationId, organizationId)))
    .returning()

  // 対応する risk も resolved にする
  if (existing.riskId) {
    await db
      .update(risks)
      .set({ status: 'resolved', resolvedAt: now, updatedAt: now })
      .where(eq(risks.id, existing.riskId))
  }

  return NextResponse.json({ item: updated })
})
