import { NextResponse } from 'next/server'
import { z } from 'zod'
import { listNoteTemplates, createNoteTemplate } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { noteTemplateErrorResponse } from '@/lib/note-errors'
import { noteTemplateNameSchema, noteBodySchema } from '@/lib/schemas'

const createTemplateSchema = z.object({
  name: noteTemplateNameSchema,
  body: noteBodySchema,
})

export const GET = withAuth(async (_req, _ctx, { organizationId }) => {
  const templates = await listNoteTemplates(organizationId)

  return NextResponse.json({
    templates: templates.map((t) => ({
      id: t.id,
      name: t.name,
      body: t.body,
    })),
  })
})

export const POST = withAuth(
  {
    permission: ['note', 'manage_templates'],
    body: createTemplateSchema,
    mapError: noteTemplateErrorResponse,
  },
  async ({ organizationId, userId, body }) => {
    const template = await createNoteTemplate({
      organizationId,
      name: body.name,
      body: body.body,
      createdByUserId: userId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ template }, { status: 201 })
  },
)
