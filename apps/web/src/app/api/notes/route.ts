import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createNote, listNotes } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { noteErrorResponse } from '@/lib/note-errors'
import {
  idSchema,
  userIdSchema,
  sensitivityLevelSchema,
  rotationPeriodDaysSchema,
  noteTitleSchema,
  noteDescriptionSchema,
  noteBodySchema,
  noteReferenceUrlSchema,
  noteCategorySchema,
} from '@/lib/schemas'

const listQuerySchema = z.object({
  q: z.string().max(200).optional(),
  status: z.enum(['active', 'archived', 'all']).optional(),
  category: noteCategorySchema.optional(),
  teamId: idSchema.optional(),
  adminUserId: idSchema.optional(),
  credentialId: idSchema.optional(),
  locationId: idSchema.optional(),
  page: z.coerce.number().int().positive().optional(),
  perPage: z.coerce.number().int().positive().max(100).optional(),
})

const createNoteSchema = z.object({
  title: noteTitleSchema,
  description: noteDescriptionSchema.optional(),
  body: noteBodySchema.optional(),
  category: noteCategorySchema.optional(),
  sensitivityLevel: sensitivityLevelSchema.optional(),
  ownerTeamId: idSchema.optional(),
  rotationPeriodDays: rotationPeriodDaysSchema.optional(),
  referenceUrl: noteReferenceUrlSchema.optional(),
  credentialIds: z.array(idSchema).max(200).optional(),
  locationIds: z.array(idSchema).max(200).optional(),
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

export const POST = withAuth(async (req, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'note', 'create')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const body = await req.json()
  const parsed = createNoteSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const note = await createNote({
      organizationId,
      ...parsed.data,
      createdByUserId: userId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ note }, { status: 201 })
  } catch (err) {
    const res = noteErrorResponse(err)
    if (res) return res
    throw err
  }
})
