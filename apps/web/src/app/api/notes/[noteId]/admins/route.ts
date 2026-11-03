import { NextResponse } from 'next/server'
import { z } from 'zod'
import { addNoteAdmin } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { noteErrorResponse } from '@/lib/note-errors'
import { idSchema, userIdSchema } from '@/lib/schemas'

const paramsSchema = z.object({ noteId: idSchema })

const addAdminSchema = z.object({
  userId: userIdSchema,
})

export const POST = withAuth(
  {
    permission: ['note', 'manage_admins'],
    params: paramsSchema,
    body: addAdminSchema,
    mapError: noteErrorResponse,
  },
  async ({ organizationId, userId, role, params, body }) => {
    const admin = await addNoteAdmin({
      noteId: params.noteId,
      userId: body.userId,
      organizationId,
      requesterUserId: userId,
      requesterRole: role,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ admin }, { status: 201 })
  },
)
