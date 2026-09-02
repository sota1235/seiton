import { NextResponse } from 'next/server'
import { and, eq, isNull, isNotNull, like, desc, asc } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityLocations, createManualLocation } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema, createManualLocationBodySchema } from '@/lib/schemas'

const querySchema = z.object({
  serviceId: idSchema.optional(),
  linkStatus: z.enum(['linked', 'unlinked']).optional(),
  // デフォルトは active のみ。'archived' でアーカイブのみ、'all' で両方
  status: z.enum(['active', 'archived', 'all']).optional(),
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

  const { serviceId, linkStatus, status, search, sort, order } = parsed.data

  const conditions = [eq(identityLocations.organizationId, organizationId)]

  if (status === 'archived') {
    conditions.push(isNotNull(identityLocations.archivedAt))
  } else if (status !== 'all') {
    conditions.push(isNull(identityLocations.archivedAt))
  }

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
      managedIntegration: { columns: { id: true, displayName: true } },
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
        managedIntegration: loc.managedIntegration
          ? { id: loc.managedIntegration.id, displayName: loc.managedIntegration.displayName }
          : null,
        isLinked,
        credentialName: isLinked ? loc.nhiLinks[0]?.credential?.service?.name ?? null : null,
        archivedAt: loc.archivedAt,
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

export const POST = withAuth(async (req, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'create')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const body = await req.json()
  const parsed = createManualLocationBodySchema.safeParse(body)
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
    const errorResponse = credentialErrorResponse(err, { notFoundStatus: 400 })
    if (errorResponse) return errorResponse
    throw err
  }
})
