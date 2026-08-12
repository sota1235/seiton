import { NextResponse } from 'next/server'
import { z } from 'zod'
import { removeNoteAdmin } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { noteErrorResponse } from '@/lib/note-errors'
import { idSchema, userIdSchema } from '@/lib/schemas'

const paramsSchema = z.object({ noteId: idSchema, userId: userIdSchema })

export const DELETE = withAuth(async (_req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'note', 'manage_admins')
  if (forbidden) return forbidden

  const { organizationId, userId, role } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  try {
    await removeNoteAdmin({
      noteId: parsedParams.data.noteId,
      userId: parsedParams.data.userId,
      organizationId,
      requesterUserId: userId,
      requesterRole: role,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    const res = noteErrorResponse(err)
    if (res) return res
    throw err
  }
})
