import { NextResponse } from 'next/server'
import { z } from 'zod'
import { removeNoteAdmin } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { noteErrorResponse } from '@/lib/note-errors'
import { idSchema, userIdSchema } from '@/lib/schemas'

const paramsSchema = z.object({ noteId: idSchema, userId: userIdSchema })

export const DELETE = withAuth(
  { permission: ['note', 'manage_admins'], params: paramsSchema, mapError: noteErrorResponse },
  async ({ organizationId, userId, role, params }) => {
    await removeNoteAdmin({
      noteId: params.noteId,
      userId: params.userId,
      organizationId,
      requesterUserId: userId,
      requesterRole: role,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  },
)
