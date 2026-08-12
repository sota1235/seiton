import { NextResponse } from 'next/server'
import { z } from 'zod'
import { NOTE_TEMPLATE_PRESET } from '@seiton/shared'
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
  const customTemplates = await listNoteTemplates(organizationId)

  return NextResponse.json({
    templates: [
      { ...NOTE_TEMPLATE_PRESET, isPreset: true },
      ...customTemplates.map((t) => ({
        id: t.id,
        name: t.name,
        body: t.body,
        isPreset: false,
      })),
    ],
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

  // プリセットと同名のテンプレートは選択 UI 上区別できないため拒否する
  if (parsed.data.name === NOTE_TEMPLATE_PRESET.name) {
    return NextResponse.json({ error: 'プリセットと同じ名前は使用できません' }, { status: 409 })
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
