import { NextResponse } from 'next/server'
import { and, eq, desc, sql } from 'drizzle-orm'
import { z } from 'zod'
import {
  db,
  identitySubstances,
  auditLogs,
  updateSubstance,
  revokeSubstance,
  SubstanceServiceError,
  RESOURCE_TYPES,
} from '@seiton/db'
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
  lastRotatedAtSchema,
} from '@/lib/schemas'

const paramsSchema = z.object({ substanceId: idSchema })

const patchSchema = z.object({
  serviceName: serviceNameSchema.optional(),
  keyType: keyTypeSchema.optional(),
  purpose: purposeSchema.optional(),
  permissions: permissionsSchema.optional(),
  ownerTeamId: idSchema.nullable().optional(),
  sensitivityLevel: sensitivityLevelSchema.optional(),
  rotationPeriodDays: rotationPeriodDaysSchema.optional(),
  lastRotatedAt: lastRotatedAtSchema.nullable().optional(),
})

export const GET = withAuth(async (_req, ctx, { organizationId }) => {
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { substanceId } = parsedParams.data

  const substance = await db.query.identitySubstances.findFirst({
    where: and(
      eq(identitySubstances.id, substanceId),
      eq(identitySubstances.organizationId, organizationId),
    ),
    with: {
      nhiLinks: {
        with: {
          location: true,
        },
      },
      admins: {
        with: {
          user: true,
        },
      },
      ownerTeam: true,
    },
  })

  if (!substance) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  const linkedLocations = substance.nhiLinks
    .filter((link) => link.location)
    .map((link) => ({
      id: link.location.id,
      identifier: link.location.identifier,
      integrationType: link.location.integrationType,
      path: link.location.path,
      lastSeenAt: link.location.lastSeenAt,
    }))

  const HISTORY_PREVIEW_LIMIT = 5
  // LIMIT+1 件取得し、超過分があれば「もっと見る」を表示する判定に使う
  // OR句を避けるため、2つのクエリに分けて結合する
  const [substanceLogs, linkLogs] = await Promise.all([
    db.query.auditLogs.findMany({
      where: and(
        eq(auditLogs.organizationId, organizationId),
        eq(auditLogs.resourceType, RESOURCE_TYPES.IDENTITY_SUBSTANCE),
        eq(auditLogs.resourceId, substanceId),
      ),
      orderBy: [desc(auditLogs.createdAt)],
      limit: HISTORY_PREVIEW_LIMIT + 1,
    }),
    db.query.auditLogs.findMany({
      where: and(
        eq(auditLogs.organizationId, organizationId),
        eq(auditLogs.resourceType, RESOURCE_TYPES.NHI_LINK),
        sql`(${auditLogs.before}->>'substanceId' = ${substanceId} OR ${auditLogs.after}->>'substanceId' = ${substanceId})`,
      ),
      orderBy: [desc(auditLogs.createdAt)],
      limit: HISTORY_PREVIEW_LIMIT + 1,
    }),
  ])
  const fetchedLogs = [...substanceLogs, ...linkLogs]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, HISTORY_PREVIEW_LIMIT + 1)

  const hasMore = fetchedLogs.length > HISTORY_PREVIEW_LIMIT
  const logs = hasMore ? fetchedLogs.slice(0, HISTORY_PREVIEW_LIMIT) : fetchedLogs

  return NextResponse.json({
    substance: {
      id: substance.id,
      serviceName: substance.serviceName,
      keyType: substance.keyType,
      purpose: substance.purpose,
      permissions: substance.permissions,
      sensitivityLevel: substance.sensitivityLevel,
      ownerTeamName: substance.ownerTeam?.name ?? null,
      ownerTeamId: substance.ownerTeamId,
      identifierHint: substance.identifierHint,
      lastRotatedAt: substance.lastRotatedAt,
      rotationPeriodDays: substance.rotationPeriodDays,
      status: substance.status,
      enrichedAt: substance.enrichedAt,
      enrichmentSource: substance.enrichmentSource,
      createdAt: substance.createdAt,
    },
    admins: substance.admins.map((admin) => ({
      id: admin.id,
      userId: admin.user.id,
      name: admin.user.name,
      email: admin.user.email,
      createdAt: admin.createdAt,
    })),
    linkedLocations,
    logs,
    hasMore,
  })
})

export const PATCH = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'update')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { substanceId } = parsedParams.data

  const body = await req.json()
  const parsed = patchSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const updated = await updateSubstance({
      substanceId,
      organizationId,
      updates: parsed.data,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ substance: updated })
  } catch (err) {
    if (err instanceof SubstanceServiceError && err.code === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Not Found' }, { status: 404 })
    }
    throw err
  }
})

export const DELETE = withAuth(async (_req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'delete')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { substanceId } = parsedParams.data

  try {
    await revokeSubstance({
      substanceId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    if (err instanceof SubstanceServiceError && err.code === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Not Found' }, { status: 404 })
    }
    throw err
  }
})
