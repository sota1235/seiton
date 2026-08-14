import { NextResponse } from 'next/server'
import { and, eq, desc, asc, ne } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityCredentials, createCredential, CredentialServiceError } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { serviceConfigErrorResponse } from '@/lib/service-config-errors'
import {
  idSchema,
  userIdSchema,
  serviceIdSchema,
  keyTypeIdSchema,
  purposeSchema,
  permissionsSchema,
  sensitivityLevelSchema,
  rotationPeriodDaysSchema,
  identifierHintSchema,
} from '@/lib/schemas'

const querySchema = z.object({
  status: z.enum(['active', 'revoked', 'all']).optional(),
  sort: z.enum(['createdAt']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
  serviceId: idSchema.optional(),
})

const postSchema = z.object({
  serviceId: serviceIdSchema,
  keyTypeId: keyTypeIdSchema,
  purpose: purposeSchema.optional(),
  permissions: permissionsSchema.optional(),
  ownerTeamId: idSchema.optional(),
  sensitivityLevel: sensitivityLevelSchema.optional(),
  rotationPeriodDays: rotationPeriodDaysSchema.optional(),
  identifierHint: identifierHintSchema.optional(),
  // 未指定の場合はサービス層で作成者が管理者になる
  adminUserIds: z.array(userIdSchema).max(50).optional(),
})

export const GET = withAuth(async (req, _ctx, { organizationId }) => {
  const { searchParams } = new URL(req.url)
  const parsed = querySchema.safeParse(Object.fromEntries(searchParams))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { status, sort, order, serviceId } = parsed.data

  const conditions = [eq(identityCredentials.organizationId, organizationId)]

  if (serviceId) {
    conditions.push(eq(identityCredentials.serviceId, serviceId))
  }

  // デフォルトは active のみ表示
  if (status === 'revoked') {
    conditions.push(eq(identityCredentials.status, 'revoked'))
  } else if (status !== 'all') {
    conditions.push(ne(identityCredentials.status, 'revoked'))
  }

  const sortColumn = identityCredentials.createdAt
  const orderFn = order === 'asc' ? asc : desc

  const credentials = await db.query.identityCredentials.findMany({
    where: and(...conditions),
    orderBy: [orderFn(sortColumn)],
    with: {
      nhiLinks: true,
      ownerTeam: true,
      service: true,
      keyType: true,
    },
  })

  const items = credentials.map((cred) => ({
    id: cred.id,
    service: { id: cred.service.id, name: cred.service.name, iconUrl: cred.service.iconUrl },
    keyType: { id: cred.keyType.id, name: cred.keyType.name },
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

  try {
    const credential = await createCredential({
      organizationId,
      ...parsed.data,
      createdByUserId: userId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ credential }, { status: 201 })
  } catch (err) {
    const errorResponse = serviceConfigErrorResponse(err)
    if (errorResponse) return errorResponse
    if (
      err instanceof CredentialServiceError &&
      (err.code === 'INVALID_ADMIN' || err.code === 'NOT_FOUND')
    ) {
      return NextResponse.json({ error: err.message }, { status: 400 })
    }
    throw err
  }
})
