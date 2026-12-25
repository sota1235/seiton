import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import {
  db,
  identityLocations,
  nhiLinks,
  performEnrichment,
  updateCredential,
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

// Enrichment / メタデータ更新のどちらもサービス層に委譲する。サービス層の例外
// （NOT_FOUND → 404、他組織のサービス・キータイプ → 400、管理 Credential の
// service / keyType 変更ロック → 409 等）は mapError でまとめて変換する
export const PATCH = withAuth(
  {
    permission: ['inventory', 'update'],
    params: paramsSchema,
    body: patchBodySchema,
    mapError: credentialErrorResponse,
  },
  async ({ organizationId, userId, params, body }) => {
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
      const { adminUserIds, ...enrichmentData } = body.enrichment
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
    }

    // metadata mode
    const existingLink = location.nhiLinks[0]
    if (!existingLink) {
      return NextResponse.json(
        { error: 'Credential が紐付けられていません。先に Enrichment を行ってください' },
        { status: 400 },
      )
    }

    // Route 内で identity_credentials を直接 UPDATE しない。
    // updateCredential が「Credential・サービス・キータイプ・オーナーチームが自組織のものか」
    // と「接続中インテグレーションの管理 Credential の service / keyType 変更ロック」を検証する。
    // ここを迂回すると、他組織のチームやサービスの ID を設定して名前を読み出せてしまう
    const updated = await updateCredential({
      credentialId: existingLink.credentialId,
      organizationId,
      updates: body.metadata,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ credential: updated })
  },
)
