import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getNoteDetail, updateNote, deleteNote } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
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

export const GET = withAuth(
  { params: paramsSchema, mapError: noteErrorResponse },
  async ({ organizationId, params }) => {
    const note = await getNoteDetail(params.noteId, organizationId)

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
  },
)

export const PATCH = withAuth(
  {
    permission: ['note', 'update'],
    params: paramsSchema,
    body: updateNoteSchema,
    mapError: noteErrorResponse,
  },
  async ({ organizationId, userId, role, params, body }) => {
    const result = await updateNote({
      noteId: params.noteId,
      organizationId,
      requesterUserId: userId,
      requesterRole: role,
      updates: body,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ note: result.note })
  },
)

export const DELETE = withAuth(
  { permission: ['note', 'delete'], params: paramsSchema, mapError: noteErrorResponse },
  async ({ organizationId, userId, params }) => {
    await deleteNote({
      noteId: params.noteId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  },
)
