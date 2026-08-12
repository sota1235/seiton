import { NextResponse } from 'next/server'
import { z } from 'zod'
import { listNoteTemplates, createNoteTemplate } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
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

export const POST = withAuth(async (req, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'note', 'manage_templates')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const body = await req.json()
  const parsed = createTemplateSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const template = await createNoteTemplate({
      organizationId,
      name: parsed.data.name,
      body: parsed.data.body,
      createdByUserId: userId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ template }, { status: 201 })
  } catch (err) {
    const res = noteTemplateErrorResponse(err)
    if (res) return res
    throw err
  }
})
