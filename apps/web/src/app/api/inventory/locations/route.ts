import { NextResponse } from 'next/server'
import { and, eq, isNull, like, desc, asc } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityLocations, createManualLocation, CredentialServiceError } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { serviceConfigErrorResponse } from '@/lib/service-config-errors'
import { idSchema, userIdSchema, locationIdentifierSchema, noteSchema } from '@/lib/schemas'

const querySchema = z.object({
  serviceId: idSchema.optional(),
  linkStatus: z.enum(['linked', 'unlinked']).optional(),
  search: z.string().max(200).optional(),
  sort: z.enum(['identifier', 'lastSeenAt', 'firstDetectedAt']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
})

export const GET = withAuth(async (req, _ctx, { organizationId }) => {
  const { searchParams } = new URL(req.url)
  const parsed = querySchema.safeParse(Object.fromEntries(searchParams))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { serviceId, linkStatus, search, sort, order } = parsed.data

  const conditions = [
    eq(identityLocations.organizationId, organizationId),
    isNull(identityLocations.deletedAt),
  ]

  if (serviceId) {
    conditions.push(eq(identityLocations.serviceId, serviceId))
  }

  if (search) {
    // LIKE のメタ文字（% _ \）をエスケープし、部分一致として扱う
    const pattern = `%${search.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
    conditions.push(like(identityLocations.identifier, pattern))
  }

  const sortColumn = sort === 'identifier'
    ? identityLocations.identifier
    : sort === 'firstDetectedAt'
      ? identityLocations.firstDetectedAt
      : identityLocations.lastSeenAt
  const orderFn = order === 'asc' ? asc : desc

  const locations = await db.query.identityLocations.findMany({
    where: and(...conditions),
    orderBy: [orderFn(sortColumn)],
    with: {
      nhiLinks: {
        with: {
          credential: {
            with: {
              service: true,
            },
          },
        },
      },
      integration: true,
      service: true,
      type: true,
    },
  })

  const items = locations
    .map((loc) => {
      const isLinked = loc.nhiLinks.length > 0

      return {
        id: loc.id,
        identifier: loc.identifier,
        service: { id: loc.service.id, name: loc.service.name },
        type: { id: loc.type.id, name: loc.type.name },
        path: loc.path,
        integrationName: loc.integration?.displayName ?? null,
        isLinked,
        credentialName: isLinked ? loc.nhiLinks[0]?.credential?.service?.name ?? null : null,
        lastSeenAt: loc.lastSeenAt,
        firstDetectedAt: loc.firstDetectedAt,
      }
    })
    .filter((item) => {
      if (linkStatus === 'linked' && !item.isLinked) return false
      if (linkStatus === 'unlinked' && item.isLinked) return false
      return true
    })

  return NextResponse.json({ items })
})

const postSchema = z.object({
  identifier: locationIdentifierSchema,
  serviceId: idSchema,
  typeId: idSchema,
  note: noteSchema.optional(),
  // 未指定の場合はサービス層で作成者が管理者になる
  adminUserIds: z.array(userIdSchema).max(50).optional(),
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
    const location = await createManualLocation({
      organizationId,
      identifier: parsed.data.identifier,
      serviceId: parsed.data.serviceId,
      typeId: parsed.data.typeId,
      note: parsed.data.note,
      adminUserIds: parsed.data.adminUserIds,
      createdByUserId: userId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ location }, { status: 201 })
  } catch (err) {
    const errorResponse = serviceConfigErrorResponse(err)
    if (errorResponse) return errorResponse
    if (err instanceof CredentialServiceError) {
      if (err.code === 'DUPLICATE') {
        return NextResponse.json({ error: err.message }, { status: 409 })
      }
      if (err.code === 'INVALID_ADMIN') {
        return NextResponse.json({ error: err.message }, { status: 400 })
      }
    }
    throw err
  }
})
