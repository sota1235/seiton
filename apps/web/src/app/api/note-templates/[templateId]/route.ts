import { NextResponse } from 'next/server'
import { z } from 'zod'
import { updateNoteTemplate, deleteNoteTemplate } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { noteTemplateErrorResponse } from '@/lib/note-errors'
import { idSchema, noteTemplateNameSchema, noteBodySchema } from '@/lib/schemas'

const paramsSchema = z.object({ templateId: idSchema })

const updateTemplateSchema = z.object({
  name: noteTemplateNameSchema.optional(),
  body: noteBodySchema.optional(),
})

export const PATCH = withAuth(
  {
    permission: ['note', 'manage_templates'],
    params: paramsSchema,
    body: updateTemplateSchema,
    mapError: noteTemplateErrorResponse,
  },
  async ({ organizationId, userId, params, body }) => {
    const template = await updateNoteTemplate({
      templateId: params.templateId,
      organizationId,
      updates: body,
      updatedByUserId: userId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ template })
  },
)

export const DELETE = withAuth(
  {
    permission: ['note', 'manage_templates'],
    params: paramsSchema,
    mapError: noteTemplateErrorResponse,
  },
  async ({ organizationId, userId, params }) => {
    await deleteNoteTemplate({
      templateId: params.templateId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  },
)
