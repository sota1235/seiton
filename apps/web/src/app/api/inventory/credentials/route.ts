import { NextResponse } from 'next/server'
import { and, eq, like, desc, asc, ne } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityCredentials, createCredential } from '@seiton/db'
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

  const conditions = [eq(identityCredentials.organizationId, organizationId)]

  // デフォルトは active のみ表示
  if (status === 'revoked') {
    conditions.push(eq(identityCredentials.status, 'revoked'))
  } else if (status !== 'all') {
    conditions.push(ne(identityCredentials.status, 'revoked'))
  }

  if (search) {
    conditions.push(like(identityCredentials.serviceName, `%${search}%`))
  }

  const sortColumn = sort === 'serviceName'
    ? identityCredentials.serviceName
    : identityCredentials.createdAt
  const orderFn = order === 'asc' ? asc : desc

  const credentials = await db.query.identityCredentials.findMany({
    where: and(...conditions),
    orderBy: [orderFn(sortColumn)],
    with: {
      nhiLinks: true,
      ownerTeam: true,
    },
  })

  const items = credentials.map((cred) => ({
    id: cred.id,
    serviceName: cred.serviceName,
    keyType: cred.keyType,
    purpose: cred.purpose,
    ownerTeamName: cred.ownerTeam?.name ?? null,
    ownerTeamId: cred.ownerTeamId,
    sensitivityLevel: cred.sensitivityLevel,
    lastRotatedAt: cred.lastRotatedAt,
    rotationPeriodDays: cred.rotationPeriodDays,
    status: cred.status,
    locationCount: cred.nhiLinks.length,
    createdAt: cred.createdAt,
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

  const credential = await createCredential({
    organizationId,
    ...parsed.data,
    actorType: 'user',
    actorId: userId,
  })

  return NextResponse.json({ credential }, { status: 201 })
})
