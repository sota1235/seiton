import { NextResponse } from 'next/server'
import { and, eq, isNull, like, desc, asc } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityLocations, createManualLocation } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { locationIdentifierSchema, integrationTypeSchema, noteSchema } from '@/lib/schemas'

const querySchema = z.object({
  integrationType: z.string().max(50).optional(),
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

  const { integrationType, linkStatus, search, sort, order } = parsed.data

  const conditions = [
    eq(identityLocations.organizationId, organizationId),
    isNull(identityLocations.deletedAt),
  ]

  if (integrationType) {
    conditions.push(eq(identityLocations.integrationType, integrationType))
  }

  if (search) {
    conditions.push(like(identityLocations.identifier, `%${search}%`))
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
    },
  })

  const items = locations
    .map((loc) => {
      const linkedCredentialCount = loc.nhiLinks.length
      const isLinked = linkedCredentialCount > 0

      return {
        id: loc.id,
        identifier: loc.identifier,
        integrationType: loc.integrationType,
        locationType: loc.locationType,
        path: loc.path,
        integrationName: loc.integration?.displayName ?? null,
        isLinked,
        linkedCredentialCount,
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
  integrationType: integrationTypeSchema,
  note: noteSchema.optional(),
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

  const location = await createManualLocation({
    organizationId,
    identifier: parsed.data.identifier,
    integrationType: parsed.data.integrationType,
    note: parsed.data.note,
    actorType: 'user',
    actorId: userId,
  })

  return NextResponse.json({ location }, { status: 201 })
})
