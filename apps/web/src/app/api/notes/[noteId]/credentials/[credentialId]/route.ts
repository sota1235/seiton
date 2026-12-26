import { NextResponse } from 'next/server'
import { z } from 'zod'
import { removeNoteCredential } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { noteErrorResponse } from '@/lib/note-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ noteId: idSchema, credentialId: idSchema })

export const DELETE = withAuth(
  { permission: ['note', 'manage_members'], params: paramsSchema, mapError: noteErrorResponse },
  async ({ organizationId, userId, role, params }) => {
    await removeNoteCredential({
      noteId: params.noteId,
      organizationId,
      credentialId: params.credentialId,
      requesterUserId: userId,
      requesterRole: role,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  },
)
