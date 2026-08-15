import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import {
  db,
  identityLocations,
  identityCredentials,
  nhiLinks,
  createAuditLog,
  performEnrichment,
  EnrichmentError,
  AUDIT_ACTIONS,
  RESOURCE_TYPES,
} from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import {
  idSchema,
  serviceIdSchema,
  keyTypeIdSchema,
  purposeSchema,
  permissionsSchema,
  sensitivityLevelSchema,
  rotationPeriodDaysSchema,
  identifierHintSchema,
} from '@/lib/schemas'

const paramsSchema = z.object({ nhiId: idSchema })

const enrichmentSchema = z.object({
  enrichment: z.object({
    serviceId: serviceIdSchema,
    keyTypeId: keyTypeIdSchema,
    purpose: purposeSchema.optional(),
    permissions: permissionsSchema.optional(),
    ownerTeamId: idSchema.optional(),
    sensitivityLevel: sensitivityLevelSchema.optional(),
    rotationPeriodDays: rotationPeriodDaysSchema.optional(),
    identifierHint: identifierHintSchema.optional(),
    adminUserIds: z.array(idSchema).optional(),
  }),
})

const metadataSchema = z.object({
  metadata: z.object({
    serviceId: serviceIdSchema.optional(),
    keyTypeId: keyTypeIdSchema.optional(),
    purpose: purposeSchema.optional(),
    permissions: permissionsSchema.optional(),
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
      // 削除済み（soft-delete）の Location は存在しないものとして扱う。
      // 返してしまうと削除後も詳細画面が開き、編集・削除を再実行できてしまう
      isNull(identityLocations.deletedAt),
    ),
    with: {
      integration: true,
      service: true,
      type: true,
      nhiLinks: {
        with: {
          credential: {
            with: {
              ownerTeam: true,
              service: true,
              keyType: true,
            },
          },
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

  const credential = location.nhiLinks[0]?.credential ?? null

  let relatedLocations: Array<{
    id: string
    identifier: string
    serviceName: string
    path: string
    lastSeenAt: Date
  }> = []
  if (credential) {
    const links = await db.query.nhiLinks.findMany({
      where: eq(nhiLinks.credentialId, credential.id),
      with: {
        location: {
          with: {
            service: true,
          },
        },
      },
    })
    relatedLocations = links
      .filter((link) => link.location && link.location.id !== nhiId)
      .map((link) => ({
        id: link.location.id,
        identifier: link.location.identifier,
        serviceName: link.location.service.name,
        path: link.location.path,
        lastSeenAt: link.location.lastSeenAt,
      }))
  }

  return NextResponse.json({
    location: {
      id: location.id,
      identifier: location.identifier,
      service: { id: location.service.id, name: location.service.name },
      type: { id: location.type.id, name: location.type.name },
      path: location.path,
      configUrl: location.configUrl,
      rawMetadata: location.rawMetadata,
      setterEmail: location.setterEmail,
      note: location.note,
      firstDetectedAt: location.firstDetectedAt,
      lastSeenAt: location.lastSeenAt,
      integrationName: location.integration?.displayName ?? null,
      // 手動作成の Location のみ編集・削除できる（スキャナ由来は次回スキャンで復元される）
      isManual: location.integrationId === null,
    },
    credential: credential
      ? {
          id: credential.id,
          service: { id: credential.service.id, name: credential.service.name, iconUrl: credential.service.iconUrl },
          keyType: { id: credential.keyType.id, name: credential.keyType.name },
          purpose: credential.purpose,
          permissions: credential.permissions,
          sensitivityLevel: credential.sensitivityLevel,
          ownerTeamName: credential.ownerTeam?.name ?? null,
          ownerTeamId: credential.ownerTeamId,
          identifierHint: credential.identifierHint,
          configUrl: credential.configUrl,
          lastRotatedAt: credential.lastRotatedAt,
          rotationPeriodDays: credential.rotationPeriodDays,
          status: credential.status,
          enrichedAt: credential.enrichedAt,
          enrichmentSource: credential.enrichmentSource,
        }
      : null,
    admins: location.admins.map((admin) => ({
      id: admin.id,
      userId: admin.user.id,
      name: admin.user.name,
      email: admin.user.email,
      createdAt: admin.createdAt,
    })),
    relatedLocations,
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
      // 削除済みの Location に Enrichment / メタデータ更新を行わせない
      isNull(identityLocations.deletedAt),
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
        adminUserIds,
        enrichmentSource: 'web',
        actorType: 'user',
        actorId: userId,
      })

      return NextResponse.json({
        credential: result.credential,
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
      { error: 'Credential が紐付けられていません。先に Enrichment を行ってください' },
      { status: 400 },
    )
  }

  const existingCredential = await db.query.identityCredentials.findFirst({
    where: eq(identityCredentials.id, existingLink.credentialId),
  })

  if (!existingCredential) {
    return NextResponse.json({ error: 'Credential が見つかりません' }, { status: 404 })
  }

  const before: Record<string, unknown> = {}
  const after: Record<string, unknown> = {}
  const updates: Partial<typeof identityCredentials.$inferInsert> = {
    updatedAt: new Date(),
  }

  for (const [key, value] of Object.entries(metadata)) {
    if (value !== undefined) {
      const existingValue = existingCredential[key as keyof typeof existingCredential]
      before[key] = existingValue
      after[key] = value
      ;(updates as Record<string, unknown>)[key] = value
    }
  }

  const [updated] = await db
    .update(identityCredentials)
    .set(updates)
    .where(eq(identityCredentials.id, existingCredential.id))
    .returning()

  await createAuditLog({
    organizationId,
    actorType: 'user',
    actorId: userId,
    action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
    resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
    resourceId: existingCredential.id,
    before,
    after,
  })

  return NextResponse.json({ credential: updated })
})
