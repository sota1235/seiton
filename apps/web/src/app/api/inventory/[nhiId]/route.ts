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
  AUDIT_ACTIONS,
  RESOURCE_TYPES,
} from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { credentialErrorResponse } from '@/lib/credential-errors'
import {
  idSchema,
  serviceIdSchema,
  keyTypeIdSchema,
  purposeSchema,
  permissionsSchema,
  sensitivityLevelSchema,
  rotationPeriodDaysSchema,
  createCredentialBodySchema,
} from '@/lib/schemas'

const paramsSchema = z.object({ nhiId: idSchema })

const enrichmentSchema = z.object({
  enrichment: createCredentialBodySchema,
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
      // アーカイブ済みも返す（閲覧と復元のため。spec-inventory-lifecycle.md §3.1）。
      // 編集・削除は archived_at を検証する各ハンドラ側で拒否する
    ),
    with: {
      integration: true,
      managedIntegration: { columns: { id: true, displayName: true } },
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
      // 接続中インテグレーションのシステム管理 Location か（バッジ表示・操作無効化用）
      managedIntegration: location.managedIntegration
        ? { id: location.managedIntegration.id, displayName: location.managedIntegration.displayName }
        : null,
      // 手動作成の Location と、切断済みインテグレーション由来の Location を編集・アーカイブできる
      // （接続中のスキャナ由来は次回スキャンで復元されるため不可。切断済みはスキャナが動かないため
      // 人間の判断に委ねる。システム管理の Location は切断時に自動解消される）
      isManual:
        (location.integrationId === null || location.integration?.status === 'disconnected') &&
        location.managedIntegrationId === null,
      // アーカイブ済みか（表示と復元ボタンの出し分けに使う）
      archivedAt: location.archivedAt,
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
          // スキャナが取得した最終使用日時。ユーザーは編集できないため更新 API には含めない
          lastUsedAt: credential.lastUsedAt,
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
      isNull(identityLocations.archivedAt),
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
        createdByUserId: userId,
        enrichmentSource: 'web',
        actorType: 'user',
        actorId: userId,
      })

      return NextResponse.json({
        credential: result.credential,
        linkedCount: result.linkedLocationCount,
      })
    } catch (err) {
      const errorResponse = credentialErrorResponse(err)
      if (errorResponse) return errorResponse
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
