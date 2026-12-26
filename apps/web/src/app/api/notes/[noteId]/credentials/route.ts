import { NextResponse } from 'next/server'
import { z } from 'zod'
import { addNoteCredentials } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { noteErrorResponse } from '@/lib/note-errors'
import { idSchema, noteMemberIdsSchema } from '@/lib/schemas'

const paramsSchema = z.object({ noteId: idSchema })

const addCredentialsSchema = z.object({
  credentialIds: noteMemberIdsSchema,
})

export const POST = withAuth(
  {
    permission: ['note', 'manage_members'],
    params: paramsSchema,
    body: addCredentialsSchema,
    mapError: noteErrorResponse,
  },
  async ({ organizationId, userId, role, params, body }) => {
    const result = await addNoteCredentials({
      noteId: params.noteId,
      organizationId,
      credentialIds: body.credentialIds,
      requesterUserId: userId,
      requesterRole: role,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ added: result.added, skipped: result.skipped })
  },
)
