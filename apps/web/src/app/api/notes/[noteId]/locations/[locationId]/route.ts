import { NextResponse } from 'next/server'
import { z } from 'zod'
import { removeNoteLocation } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { noteErrorResponse } from '@/lib/note-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ noteId: idSchema, locationId: idSchema })

export const DELETE = withAuth(async (_req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'note', 'manage_members')
  if (forbidden) return forbidden

  const { organizationId, userId, role } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  try {
    await removeNoteLocation({
      noteId: parsedParams.data.noteId,
      organizationId,
      locationId: parsedParams.data.locationId,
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
