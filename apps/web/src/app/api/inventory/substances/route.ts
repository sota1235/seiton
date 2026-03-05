import { NextResponse } from 'next/server'
import { and, eq, like, desc, asc, ne } from 'drizzle-orm'
import { z } from 'zod'
import { db, identitySubstances, createSubstance } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import {
  idSchema,
  serviceNameSchema,
  keyTypeSchema,
  purposeSchema,
  permissionsSchema,
  sensitivityLevelSchema,
  rotationPeriodDaysSchema,
  identifierHintSchema,
} from '@/lib/schemas'

const querySchema = z.object({
  search: z.string().max(200).optional(),
  status: z.enum(['active', 'revoked', 'all']).optional(),
  sort: z.enum(['serviceName', 'createdAt']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
})

const postSchema = z.object({
  serviceName: serviceNameSchema,
  keyType: keyTypeSchema,
  purpose: purposeSchema.optional(),
  permissions: permissionsSchema.optional(),
  ownerTeamId: idSchema.optional(),
  sensitivityLevel: sensitivityLevelSchema.optional(),
  rotationPeriodDays: rotationPeriodDaysSchema.optional(),
  identifierHint: identifierHintSchema.optional(),
})

export const GET = withAuth(async (req, _ctx, { organizationId }) => {
  const { searchParams } = new URL(req.url)
  const parsed = querySchema.safeParse(Object.fromEntries(searchParams))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { search, status, sort, order } = parsed.data

  const conditions = [eq(identitySubstances.organizationId, organizationId)]

  // デフォルトは active のみ表示
  if (status === 'revoked') {
    conditions.push(eq(identitySubstances.status, 'revoked'))
  } else if (status !== 'all') {
    conditions.push(ne(identitySubstances.status, 'revoked'))
  }

  if (search) {
    conditions.push(like(identitySubstances.serviceName, `%${search}%`))
  }

  const sortColumn = sort === 'serviceName'
    ? identitySubstances.serviceName
    : identitySubstances.createdAt
  const orderFn = order === 'asc' ? asc : desc

  const substances = await db.query.identitySubstances.findMany({
    where: and(...conditions),
    orderBy: [orderFn(sortColumn)],
    with: {
      nhiLinks: true,
      ownerTeam: true,
    },
  })

  const items = substances.map((sub) => ({
    id: sub.id,
    serviceName: sub.serviceName,
    keyType: sub.keyType,
    purpose: sub.purpose,
    ownerTeamName: sub.ownerTeam?.name ?? null,
    ownerTeamId: sub.ownerTeamId,
    sensitivityLevel: sub.sensitivityLevel,
    lastRotatedAt: sub.lastRotatedAt,
    rotationPeriodDays: sub.rotationPeriodDays,
    status: sub.status,
    locationCount: sub.nhiLinks.length,
    createdAt: sub.createdAt,
  }))

  return NextResponse.json({ items })
})

export const POST = withAuth(async (req, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'create')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const body = await req.json()
  const parsed = postSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const substance = await createSubstance({
    organizationId,
    ...parsed.data,
    actorType: 'user',
    actorId: userId,
  })

  return NextResponse.json({ substance }, { status: 201 })
})
