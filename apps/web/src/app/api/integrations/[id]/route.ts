import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, integrations } from '@seiton/db'
import { deleteCredential } from '@seiton/credentials-db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ id: idSchema })

export const DELETE = withAuth(async (_req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'integration', 'delete')
  if (forbidden) return forbidden

  const { organizationId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  const { id } = parsed.data

  const [deleted] = await db
    .delete(integrations)
    .where(and(eq(integrations.id, id), eq(integrations.organizationId, organizationId)))
    .returning()

  if (!deleted) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  // credentials DB からも削除
  await deleteCredential(id)

  return new NextResponse(null, { status: 204 })
})
