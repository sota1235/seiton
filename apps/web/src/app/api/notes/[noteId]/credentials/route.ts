import { NextResponse } from 'next/server'
import { z } from 'zod'
import { addNoteCredentials } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { noteErrorResponse } from '@/lib/note-errors'
import { idSchema, noteMemberIdsSchema } from '@/lib/schemas'

const paramsSchema = z.object({ noteId: idSchema })

const addCredentialsSchema = z.object({
  credentialIds: noteMemberIdsSchema,
})

export const POST = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'note', 'manage_members')
  if (forbidden) return forbidden

  const { organizationId, userId, role } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  const body = await req.json()
  const parsed = addCredentialsSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const result = await addNoteCredentials({
      noteId: parsedParams.data.noteId,
      organizationId,
      credentialIds: parsed.data.credentialIds,
      requesterUserId: userId,
      requesterRole: role,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ added: result.added, skipped: result.skipped })
  } catch (err) {
    const res = noteErrorResponse(err)
    if (res) return res
    throw err
  }
})
