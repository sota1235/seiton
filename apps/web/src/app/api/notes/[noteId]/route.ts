import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getNoteDetail, updateNote, deleteNote } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { noteErrorResponse } from '@/lib/note-errors'
import {
  idSchema,
  noteTitleSchema,
  noteDescriptionSchema,
  noteBodySchema,
  noteCategorySchema,
  noteStatusSchema,
} from '@/lib/schemas'

const paramsSchema = z.object({ noteId: idSchema })

const updateNoteSchema = z.object({
  title: noteTitleSchema.optional(),
  description: noteDescriptionSchema.nullable().optional(),
  body: noteBodySchema.nullable().optional(),
  category: noteCategorySchema.optional(),
  ownerTeamId: idSchema.nullable().optional(),
  status: noteStatusSchema.optional(),
})

export const GET = withAuth(async (_req, ctx, { organizationId }) => {
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  try {
    const note = await getNoteDetail(parsedParams.data.noteId, organizationId)

    return NextResponse.json({
      note: {
        id: note.id,
        title: note.title,
        description: note.description,
        body: note.body,
        category: note.category,
        status: note.status,
        // システムノート（自動生成）の識別。UI でバッジ表示・操作無効化に使う
        systemKey: note.systemKey,
        ownerTeam: note.ownerTeam ? { id: note.ownerTeam.id, name: note.ownerTeam.name } : null,
        admins: note.admins.map((a) => ({
          userId: a.user.id,
          name: a.user.name,
          email: a.user.email,
          addedAt: a.createdAt,
        })),
        credentials: note.noteCredentials.map((nc) => ({
          id: nc.credential.id,
          serviceName: nc.credential.service?.name ?? null,
          keyTypeName: nc.credential.keyType?.name ?? null,
          identifierHint: nc.credential.identifierHint,
          sensitivityLevel: nc.credential.sensitivityLevel,
          rotationPeriodDays: nc.credential.rotationPeriodDays,
          lastRotatedAt: nc.credential.lastRotatedAt,
          status: nc.credential.status,
          locationCount: nc.credential.nhiLinks.length,
          addedAt: nc.createdAt,
          managedIntegration: nc.credential.managedIntegration
            ? {
                id: nc.credential.managedIntegration.id,
                displayName: nc.credential.managedIntegration.displayName,
              }
            : null,
        })),
        createdAt: note.createdAt,
        updatedAt: note.updatedAt,
      },
    })
  } catch (err) {
    const res = noteErrorResponse(err)
    if (res) return res
    throw err
  }
})

export const PATCH = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'note', 'update')
  if (forbidden) return forbidden

  const { organizationId, userId, role } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  const body = await req.json()
  const parsed = updateNoteSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const result = await updateNote({
      noteId: parsedParams.data.noteId,
      organizationId,
      requesterUserId: userId,
      requesterRole: role,
      updates: parsed.data,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ note: result.note })
  } catch (err) {
    const res = noteErrorResponse(err)
    if (res) return res
    throw err
  }
})

export const DELETE = withAuth(async (_req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'note', 'delete')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  try {
    await deleteNote({
      noteId: parsedParams.data.noteId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    const res = noteErrorResponse(err)
    if (res) return res
    throw err
  }
})
