import { NextResponse } from 'next/server'
import { z } from 'zod'
import { NOTE_TEMPLATE_PRESET } from '@seiton/shared'
import { updateNoteTemplate, deleteNoteTemplate } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { noteTemplateErrorResponse } from '@/lib/note-errors'
import { idSchema, noteTemplateNameSchema, noteBodySchema } from '@/lib/schemas'

const paramsSchema = z.object({ templateId: idSchema })

const updateTemplateSchema = z.object({
  name: noteTemplateNameSchema.optional(),
  body: noteBodySchema.optional(),
})

export const PATCH = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'note', 'manage_templates')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  // プリセットはシステム提供のため編集不可
  if (parsedParams.data.templateId === NOTE_TEMPLATE_PRESET.id) {
    return NextResponse.json({ error: 'プリセットテンプレートは編集できません' }, { status: 400 })
  }

  const body = await req.json()
  const parsed = updateTemplateSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  if (parsed.data.name === NOTE_TEMPLATE_PRESET.name) {
    return NextResponse.json({ error: 'プリセットと同じ名前は使用できません' }, { status: 409 })
  }

  try {
    const template = await updateNoteTemplate({
      templateId: parsedParams.data.templateId,
      organizationId,
      updates: parsed.data,
      updatedByUserId: userId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ template })
  } catch (err) {
    const res = noteTemplateErrorResponse(err)
    if (res) return res
    throw err
  }
})

export const DELETE = withAuth(async (_req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'note', 'manage_templates')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  // プリセットはシステム提供のため削除不可
  if (parsedParams.data.templateId === NOTE_TEMPLATE_PRESET.id) {
    return NextResponse.json({ error: 'プリセットテンプレートは削除できません' }, { status: 400 })
  }

  try {
    await deleteNoteTemplate({
      templateId: parsedParams.data.templateId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    const res = noteTemplateErrorResponse(err)
    if (res) return res
    throw err
  }
})
