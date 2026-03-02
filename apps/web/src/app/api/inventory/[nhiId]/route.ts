import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import {
  db,
  identityLocations,
  identitySubstances,
  nhiLinks,
  createAuditLog,
  performEnrichment,
  EnrichmentError,
  addSubstanceAdmin,
  AUDIT_ACTIONS,
  RESOURCE_TYPES,
} from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import {
  idSchema,
  serviceNameSchema,
  keyTypeSchema,
  purposeSchema,
  permissionsSchema,
  ownerTeamNameSchema,
  sensitivityLevelSchema,
  rotationPeriodDaysSchema,
  identifierHintSchema,
} from '@/lib/schemas'

const paramsSchema = z.object({ nhiId: idSchema })

const enrichmentSchema = z.object({
  enrichment: z.object({
    serviceName: serviceNameSchema,
    keyType: keyTypeSchema,
    purpose: purposeSchema.optional(),
    permissions: permissionsSchema.optional(),
    ownerTeamName: ownerTeamNameSchema.optional(),
    ownerTeamId: idSchema.optional(),
    sensitivityLevel: sensitivityLevelSchema.optional(),
    rotationPeriodDays: rotationPeriodDaysSchema.optional(),
    identifierHint: identifierHintSchema.optional(),
    adminUserIds: z.array(idSchema).optional(),
  }),
})

const metadataSchema = z.object({
  metadata: z.object({
    serviceName: serviceNameSchema.optional(),
    keyType: keyTypeSchema.optional(),
    purpose: purposeSchema.optional(),
    permissions: permissionsSchema.optional(),
    ownerTeamName: ownerTeamNameSchema.optional(),
    ownerTeamId: idSchema.nullable().optional(),
    sensitivityLevel: sensitivityLevelSchema.optional(),
    rotationPeriodDays: rotationPeriodDaysSchema.optional(),
  }),
})

const patchBodySchema = z.union([enrichmentSchema, metadataSchema])

export const GET = withAuth(async (_req, ctx, { organizationId }) => {
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { nhiId } = parsedParams.data

  const location = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, nhiId),
      eq(identityLocations.organizationId, organizationId),
    ),
    with: {
      integration: true,
      risks: {
        with: {
          policy: true,
        },
      },
      nhiLinks: {
        with: {
          substance: true,
        },
      },
      admins: {
        with: {
          user: true,
        },
      },
    },
  })

  if (!location) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  const substance = location.nhiLinks[0]?.substance ?? null

  let relatedLocations: Array<{
    id: string
    identifier: string
    integrationType: string
    path: string
    lastSeenAt: Date
  }> = []
  if (substance) {
    const links = await db.query.nhiLinks.findMany({
      where: eq(nhiLinks.substanceId, substance.id),
      with: {
        location: true,
      },
    })
    relatedLocations = links
      .filter((link) => link.location && link.location.id !== nhiId)
      .map((link) => ({
        id: link.location.id,
        identifier: link.location.identifier,
        integrationType: link.location.integrationType,
        path: link.location.path,
        lastSeenAt: link.location.lastSeenAt,
      }))
  }

  return NextResponse.json({
    location: {
      id: location.id,
      identifier: location.identifier,
      integrationType: location.integrationType,
      locationType: location.locationType,
      path: location.path,
      rawMetadata: location.rawMetadata,
      setterEmail: location.setterEmail,
      firstDetectedAt: location.firstDetectedAt,
      lastSeenAt: location.lastSeenAt,
      integrationName: location.integration?.displayName ?? null,
    },
    substance: substance
      ? {
          id: substance.id,
          serviceName: substance.serviceName,
          keyType: substance.keyType,
          purpose: substance.purpose,
          permissions: substance.permissions,
          sensitivityLevel: substance.sensitivityLevel,
          ownerTeamName: substance.ownerTeamName,
          ownerTeamId: substance.ownerTeamId,
          identifierHint: substance.identifierHint,
          lastRotatedAt: substance.lastRotatedAt,
          rotationPeriodDays: substance.rotationPeriodDays,
          status: substance.status,
          enrichedAt: substance.enrichedAt,
          enrichmentSource: substance.enrichmentSource,
        }
      : null,
    admins: location.admins.map((admin) => ({
      id: admin.id,
      userId: admin.user.id,
      name: admin.user.name,
      email: admin.user.email,
      createdAt: admin.createdAt,
    })),
    risks: location.risks.map((risk) => ({
      id: risk.id,
      severity: risk.severity,
      status: risk.status,
      policyName: risk.policy?.name ?? null,
      detectedAt: risk.detectedAt,
      resolvedAt: risk.resolvedAt,
    })),
    relatedLocations,
  })
})

export const PATCH = withAuth(async (req, ctx, { organizationId, userId }) => {
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { nhiId } = parsedParams.data

  const body = await req.json()
  const parsedBody = patchBodySchema.safeParse(body)
  if (!parsedBody.success) {
    return NextResponse.json({ error: parsedBody.error.flatten() }, { status: 400 })
  }

  const location = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, nhiId),
      eq(identityLocations.organizationId, organizationId),
    ),
    with: {
      nhiLinks: true,
    },
  })

  if (!location) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  if ('enrichment' in parsedBody.data) {
    try {
      const { adminUserIds, ...enrichmentData } = parsedBody.data.enrichment
      const result = await performEnrichment({
        locationId: nhiId,
        organizationId,
        enrichment: enrichmentData,
        enrichmentSource: 'web',
        actorType: 'user',
        actorId: userId,
      })

      if (adminUserIds && adminUserIds.length > 0) {
        for (const adminUserId of adminUserIds) {
          await addSubstanceAdmin({
            substanceId: result.substance.id,
            userId: adminUserId,
            organizationId,
            actorType: 'user',
            actorId: userId,
          })
        }
      }

      return NextResponse.json({
        substance: result.substance,
        linkedCount: result.linkedLocationCount,
      })
    } catch (err) {
      if (err instanceof EnrichmentError) {
        if (err.code === 'NOT_FOUND') {
          return NextResponse.json({ error: 'Not Found' }, { status: 404 })
        }
        return NextResponse.json({ error: err.message }, { status: 400 })
      }
      throw err
    }
  }

  // metadata mode
  const { metadata } = parsedBody.data
  const existingLink = location.nhiLinks[0]
  if (!existingLink) {
    return NextResponse.json(
      { error: 'Substance が紐付けられていません。先に Enrichment を行ってください' },
      { status: 400 },
    )
  }

  const existingSubstance = await db.query.identitySubstances.findFirst({
    where: eq(identitySubstances.id, existingLink.substanceId),
  })

  if (!existingSubstance) {
    return NextResponse.json({ error: 'Substance が見つかりません' }, { status: 404 })
  }

  const before: Record<string, unknown> = {}
  const after: Record<string, unknown> = {}
  const updates: Partial<typeof identitySubstances.$inferInsert> = {
    updatedAt: new Date(),
  }

  for (const [key, value] of Object.entries(metadata)) {
    if (value !== undefined) {
      const existingValue = existingSubstance[key as keyof typeof existingSubstance]
      before[key] = existingValue
      after[key] = value
      ;(updates as Record<string, unknown>)[key] = value
    }
  }

  const [updated] = await db
    .update(identitySubstances)
    .set(updates)
    .where(eq(identitySubstances.id, existingSubstance.id))
    .returning()

  await createAuditLog({
    organizationId,
    actorType: 'user',
    actorId: userId,
    action: AUDIT_ACTIONS.SUBSTANCE_UPDATE,
    resourceType: RESOURCE_TYPES.IDENTITY_SUBSTANCE,
    resourceId: existingSubstance.id,
    before,
    after,
  })

  return NextResponse.json({ substance: updated })
})
