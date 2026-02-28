import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { createId } from '@paralleldrive/cuid2'
import {
  db,
  identityLocations,
  identitySubstances,
  nhiLinks,
  inboxItems,
  createAuditLog,
} from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

const paramsSchema = z.object({ nhiId: z.string().min(1) })

const enrichmentSchema = z.object({
  enrichment: z.object({
    serviceName: z.string().min(1),
    keyType: z.string().min(1),
    purpose: z.string().optional(),
    permissions: z.string().optional(),
    ownerTeamName: z.string().optional(),
    sensitivityLevel: z.enum(['critical', 'high', 'medium', 'low']).optional(),
    rotationPeriodDays: z.number().int().positive().optional(),
    identifierHint: z.string().optional(),
  }),
})

const metadataSchema = z.object({
  metadata: z.object({
    serviceName: z.string().min(1).optional(),
    keyType: z.string().min(1).optional(),
    purpose: z.string().optional(),
    permissions: z.string().optional(),
    ownerTeamName: z.string().optional(),
    sensitivityLevel: z.enum(['critical', 'high', 'medium', 'low']).optional(),
    rotationPeriodDays: z.number().int().positive().optional(),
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
          identifierHint: substance.identifierHint,
          lastRotatedAt: substance.lastRotatedAt,
          rotationPeriodDays: substance.rotationPeriodDays,
          status: substance.status,
          enrichedAt: substance.enrichedAt,
          enrichmentSource: substance.enrichmentSource,
        }
      : null,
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
    if (location.nhiLinks.length > 0) {
      return NextResponse.json(
        { error: 'この Location は既に Substance に紐付けられています' },
        { status: 400 },
      )
    }

    const { enrichment } = parsedBody.data
    const now = new Date()
    const substanceId = createId()

    const [newSubstance] = await db
      .insert(identitySubstances)
      .values({
        id: substanceId,
        organizationId,
        serviceName: enrichment.serviceName,
        keyType: enrichment.keyType,
        purpose: enrichment.purpose ?? null,
        permissions: enrichment.permissions ?? null,
        ownerTeamName: enrichment.ownerTeamName ?? null,
        sensitivityLevel: enrichment.sensitivityLevel ?? 'medium',
        rotationPeriodDays: enrichment.rotationPeriodDays ?? null,
        identifierHint: enrichment.identifierHint ?? null,
        enrichedBy: userId,
        enrichedAt: now,
        enrichmentSource: 'web',
      })
      .returning()

    // 同一 identifier の未リンク Location を検索してリンク
    const sameIdentifierLocations = await db.query.identityLocations.findMany({
      where: and(
        eq(identityLocations.organizationId, organizationId),
        eq(identityLocations.identifier, location.identifier),
        isNull(identityLocations.deletedAt),
      ),
      with: {
        nhiLinks: true,
      },
    })

    const unlinkedLocations = sameIdentifierLocations.filter(
      (loc) => loc.nhiLinks.length === 0,
    )

    for (const loc of unlinkedLocations) {
      await db.insert(nhiLinks).values({
        id: createId(),
        locationId: loc.id,
        substanceId,
      })

      // unlinked タイプの inbox_items を resolved に
      await db
        .update(inboxItems)
        .set({
          status: 'resolved',
          resolvedAt: now,
          resolvedBy: userId,
          updatedAt: now,
        })
        .where(
          and(
            eq(inboxItems.organizationId, organizationId),
            eq(inboxItems.locationId, loc.id),
            eq(inboxItems.type, 'unlinked'),
            eq(inboxItems.status, 'open'),
          ),
        )
    }

    await createAuditLog({
      organizationId,
      actorType: 'user',
      actorId: userId,
      action: 'enrichment.create',
      resourceType: 'identity_substance',
      resourceId: substanceId,
      after: {
        serviceName: enrichment.serviceName,
        keyType: enrichment.keyType,
        linkedLocationCount: unlinkedLocations.length,
      },
    })

    return NextResponse.json({
      substance: newSubstance,
      linkedCount: unlinkedLocations.length,
    })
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
    action: 'substance.update',
    resourceType: 'identity_substance',
    resourceId: existingSubstance.id,
    before,
    after,
  })

  return NextResponse.json({ substance: updated })
})
