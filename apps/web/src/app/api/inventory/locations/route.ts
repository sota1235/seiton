import { NextResponse } from 'next/server'
import { and, eq, isNull, like, desc, asc } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityLocations, createManualLocation } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { locationIdentifierSchema, integrationTypeSchema, noteSchema } from '@/lib/schemas'

const querySchema = z.object({
  integrationType: z.string().max(50).optional(),
  linkStatus: z.enum(['linked', 'unlinked']).optional(),
  riskLevel: z.string().max(50).optional(),
  search: z.string().max(200).optional(),
  sort: z.enum(['identifier', 'lastSeenAt', 'firstDetectedAt']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
})

const SEVERITY_ORDER: Record<string, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
}

export const GET = withAuth(async (req, _ctx, { organizationId }) => {
  const { searchParams } = new URL(req.url)
  const parsed = querySchema.safeParse(Object.fromEntries(searchParams))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { integrationType, linkStatus, riskLevel, search, sort, order } = parsed.data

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
          substance: true,
        },
      },
      integration: true,
      risks: true,
    },
  })

  const items = locations
    .map((loc) => {
      const isLinked = loc.nhiLinks.length > 0
      const highestRiskSeverity = loc.risks.reduce<string | null>((max, risk) => {
        if (!max) return risk.severity
        return (SEVERITY_ORDER[risk.severity] ?? 0) > (SEVERITY_ORDER[max] ?? 0) ? risk.severity : max
      }, null)

      return {
        id: loc.id,
        identifier: loc.identifier,
        integrationType: loc.integrationType,
        locationType: loc.locationType,
        path: loc.path,
        integrationName: loc.integration?.displayName ?? null,
        isLinked,
        substanceName: isLinked ? loc.nhiLinks[0]?.substance?.serviceName ?? null : null,
        highestRiskSeverity,
        riskCount: loc.risks.length,
        lastSeenAt: loc.lastSeenAt,
        firstDetectedAt: loc.firstDetectedAt,
      }
    })
    .filter((item) => {
      if (linkStatus === 'linked' && !item.isLinked) return false
      if (linkStatus === 'unlinked' && item.isLinked) return false
      if (riskLevel && item.highestRiskSeverity !== riskLevel) return false
      return true
    })

  return NextResponse.json({ items })
})

const postSchema = z.object({
  identifier: locationIdentifierSchema,
  integrationType: integrationTypeSchema,
  note: noteSchema.optional(),
})

export const POST = withAuth(async (req, _ctx, { organizationId, userId }) => {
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
