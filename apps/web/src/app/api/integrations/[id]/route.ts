import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, integrations, identityLocations, scanLogs } from '@seiton/db'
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

  const deleted = await db.transaction(async (tx) => {
    // 外部キー制約のある子レコードを先に削除
    await tx.delete(identityLocations).where(eq(identityLocations.integrationId, id))
    await tx.delete(scanLogs).where(eq(scanLogs.integrationId, id))

    const [row] = await tx
      .delete(integrations)
      .where(and(eq(integrations.id, id), eq(integrations.organizationId, organizationId)))
      .returning()
    return row
  })

  if (!deleted) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  // credentials DB からも削除（別 DB なのでトランザクション外）
  await deleteCredential(id)

  return new NextResponse(null, { status: 204 })
})
