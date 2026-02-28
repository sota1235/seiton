import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, inboxItems } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'

const paramsSchema = z.object({ id: z.string().min(1) })

const SNOOZE_DAYS = 7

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
  const snoozedUntil = new Date(now.getTime() + SNOOZE_DAYS * 24 * 60 * 60 * 1000)

  const [updated] = await db
    .update(inboxItems)
    .set({ status: 'snoozed', snoozedUntil, updatedAt: now })
    .where(and(eq(inboxItems.id, id), eq(inboxItems.organizationId, organizationId)))
    .returning()

  return NextResponse.json({ item: updated })
})
