import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, inboxItems } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ id: idSchema })

const patchBodySchema = z.object({
  status: z.enum(['open', 'in_progress', 'resolved', 'snoozed', 'dismissed']),
})

export const PATCH = withAuth(async (req, ctx, { organizationId, userId }) => {
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { id } = parsedParams.data

  const parsedBody = patchBodySchema.safeParse(await req.json())
  if (!parsedBody.success) {
    return NextResponse.json({ error: parsedBody.error.flatten() }, { status: 400 })
  }
  const { status } = parsedBody.data

  const existing = await db.query.inboxItems.findFirst({
    where: and(eq(inboxItems.id, id), eq(inboxItems.organizationId, organizationId)),
  })

  if (!existing) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  const now = new Date()
  const updates: Partial<typeof inboxItems.$inferInsert> = {
    status,
    updatedAt: now,
  }

  if (status === 'resolved') {
    updates.resolvedAt = now
    updates.resolvedBy = userId
  }

  const [updated] = await db
    .update(inboxItems)
    .set(updates)
    .where(and(eq(inboxItems.id, id), eq(inboxItems.organizationId, organizationId)))
    .returning()

  return NextResponse.json({ item: updated })
})
