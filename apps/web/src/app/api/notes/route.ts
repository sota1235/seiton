import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createNote, listNotes } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { noteErrorResponse } from '@/lib/note-errors'
import {
  idSchema,
  userIdSchema,
  noteTitleSchema,
  noteDescriptionSchema,
  noteBodySchema,
  noteCategorySchema,
} from '@/lib/schemas'

const listQuerySchema = z.object({
  q: z.string().max(200).optional(),
  status: z.enum(['active', 'archived', 'all']).optional(),
  category: noteCategorySchema.optional(),
  teamId: idSchema.optional(),
  adminUserId: idSchema.optional(),
  credentialId: idSchema.optional(),
  page: z.coerce.number().int().positive().optional(),
  perPage: z.coerce.number().int().positive().max(100).optional(),
})

const createNoteSchema = z.object({
  title: noteTitleSchema,
  description: noteDescriptionSchema.optional(),
  body: noteBodySchema.optional(),
  category: noteCategorySchema.optional(),
  ownerTeamId: idSchema.optional(),
  credentialIds: z.array(idSchema).max(200).optional(),
  adminUserIds: z.array(userIdSchema).max(50).optional(),
})

export const GET = withAuth(async (req, _ctx, { organizationId }) => {
  const { searchParams } = new URL(req.url)
  const parsed = listQuerySchema.safeParse(Object.fromEntries(searchParams))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const result = await listNotes({
    organizationId,
    ...parsed.data,
  })

  return NextResponse.json(result)
})

export const POST = withAuth(
  { permission: ['note', 'create'], body: createNoteSchema, mapError: noteErrorResponse },
  async ({ organizationId, userId, body }) => {
    const note = await createNote({
      organizationId,
      ...body,
      createdByUserId: userId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ note }, { status: 201 })
  },
)
