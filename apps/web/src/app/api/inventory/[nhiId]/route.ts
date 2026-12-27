import { NextResponse } from 'next/server'
import { and, eq, inArray, isNull } from 'drizzle-orm'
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

export const GET = withAuth({ params: paramsSchema }, async ({ organizationId, params }) => {
  const { nhiId } = params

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
      ownerTeam: { columns: { name: true } },
      nhiLinks: {
        orderBy: (link, { asc }) => [asc(link.createdAt), asc(link.id)],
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

  // アーカイブしても紐付けは残るため、稼働中の Credential を先に並べる
  const linked = location.nhiLinks.map((link) => link.credential)
  const credentials = [
    ...linked.filter((c) => c.status !== 'archived'),
    ...linked.filter((c) => c.status === 'archived'),
  ]
  const credential = credentials[0] ?? null

  const relatedLocations = new Map<
    string,
    { id: string; identifier: string; serviceName: string; path: string; lastSeenAt: Date }
  >()
  if (credentials.length > 0) {
    const links = await db.query.nhiLinks.findMany({
      where: inArray(
        nhiLinks.credentialId,
        credentials.map((c) => c.id),
      ),
      with: { location: { with: { service: true } } },
    })
    for (const { location: related } of links) {
      if (!related || related.id === nhiId) continue
      relatedLocations.set(related.id, {
        id: related.id,
        identifier: related.identifier,
        serviceName: related.service.name,
        path: related.path,
        lastSeenAt: related.lastSeenAt,
      })
    }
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
      ownerTeamName: location.ownerTeam?.name ?? null,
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
      archivedReason: location.archivedReason,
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
    credentials: credentials.map((c) => ({
      id: c.id,
      name: c.name,
      serviceName: c.service.name,
      keyTypeName: c.keyType.name,
      identifierHint: c.identifierHint,
      sensitivityLevel: c.sensitivityLevel,
      status: c.status,
      issuerStatus: c.issuerStatus,
      issuerMissingSince: c.issuerMissingSince,
      plannedAction: c.plannedAction,
    })),
    admins: location.admins.map((admin) => ({
      id: admin.id,
      userId: admin.user.id,
      name: admin.user.name,
      email: admin.user.email,
      // 接続先のラベルが正なので、画面からは外せない（切断後はスキャンが動かないため外せる）
      managedByLabel: admin.source === 'label' && location.integration?.status !== 'disconnected',
      createdAt: admin.createdAt,
    })),
    relatedLocations: [...relatedLocations.values()],
  })
})

// Enrichment モードだけがサービス層の例外を変換する（メタデータ更新は Route 内で完結する）ため、
// mapError は使わず Enrichment 分岐の中で try/catch する
export const PATCH = withAuth(
  { permission: ['inventory', 'update'], params: paramsSchema, body: patchBodySchema },
  async ({ organizationId, userId, actor, params, body }) => {
    const { nhiId } = params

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

    if ('enrichment' in body) {
      try {
        const { adminUserIds, ...enrichmentData } = body.enrichment
        const result = await performEnrichment({
          locationId: nhiId,
          organizationId,
          enrichment: enrichmentData,
          adminUserIds,
          createdByUserId: userId,
          enrichmentSource: 'web',
          actor,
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
    const { metadata } = body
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
      actor,
      action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: existingCredential.id,
      before,
      after,
    })

    return NextResponse.json({ credential: updated })
  },
)
