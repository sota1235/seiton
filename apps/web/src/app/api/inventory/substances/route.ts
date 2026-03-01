import { NextResponse } from 'next/server'
import { and, eq, like, desc, asc, ne } from 'drizzle-orm'
import { z } from 'zod'
import { db, identitySubstances, createSubstance } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import {
  serviceNameSchema,
  keyTypeSchema,
  purposeSchema,
  permissionsSchema,
  ownerTeamNameSchema,
  sensitivityLevelSchema,
  rotationPeriodDaysSchema,
  identifierHintSchema,
} from '@/lib/schemas'

const querySchema = z.object({
  search: z.string().max(200).optional(),
  riskLevel: z.string().max(50).optional(),
  status: z.enum(['active', 'revoked', 'all']).optional(),
  sort: z.enum(['serviceName', 'createdAt']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
})

const postSchema = z.object({
  serviceName: serviceNameSchema,
  keyType: keyTypeSchema,
  purpose: purposeSchema.optional(),
  permissions: permissionsSchema.optional(),
  ownerTeamName: ownerTeamNameSchema.optional(),
  sensitivityLevel: sensitivityLevelSchema.optional(),
  rotationPeriodDays: rotationPeriodDaysSchema.optional(),
  identifierHint: identifierHintSchema.optional(),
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

  const { search, riskLevel, status, sort, order } = parsed.data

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
      nhiLinks: {
        with: {
          location: {
            with: {
              risks: true,
            },
          },
        },
      },
      risks: true,
      ownerTeam: true,
    },
  })

  const items = substances
    .map((sub) => {
      const allRisks = [
        ...sub.risks,
        ...sub.nhiLinks.flatMap((link) => link.location?.risks ?? []),
      ]
      const highestRiskSeverity = allRisks.reduce<string | null>((max, risk) => {
        if (!max) return risk.severity
        return (SEVERITY_ORDER[risk.severity] ?? 0) > (SEVERITY_ORDER[max] ?? 0) ? risk.severity : max
      }, null)

      return {
        id: sub.id,
        serviceName: sub.serviceName,
        keyType: sub.keyType,
        purpose: sub.purpose,
        ownerTeamName: sub.ownerTeam?.name ?? sub.ownerTeamName,
        ownerTeamId: sub.ownerTeamId,
        sensitivityLevel: sub.sensitivityLevel,
        lastRotatedAt: sub.lastRotatedAt,
        rotationPeriodDays: sub.rotationPeriodDays,
        status: sub.status,
        locationCount: sub.nhiLinks.length,
        highestRiskSeverity,
        riskCount: allRisks.length,
        createdAt: sub.createdAt,
      }
    })
    .filter((item) => {
      if (riskLevel && item.highestRiskSeverity !== riskLevel) return false
      return true
    })

  return NextResponse.json({ items })
})

export const POST = withAuth(async (req, _ctx, { organizationId, userId }) => {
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
