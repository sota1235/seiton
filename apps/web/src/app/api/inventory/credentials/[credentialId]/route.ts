import { NextResponse } from 'next/server'
import { and, eq, desc, sql } from 'drizzle-orm'
import { z } from 'zod'
import {
  db,
  identityCredentials,
  auditLogs,
  updateCredential,
  archiveCredential,
  integrations,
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
  credentialNameSchema,
  permissionsSchema,
  sensitivityLevelSchema,
  rotationPeriodDaysSchema,
  lastRotatedAtSchema,
} from '@/lib/schemas'

const paramsSchema = z.object({ credentialId: idSchema })

const patchSchema = z.object({
  serviceId: serviceIdSchema.optional(),
  keyTypeId: keyTypeIdSchema.optional(),
  // 空文字（入力欄を空にして保存）は名前を消す指定として null に揃える
  name: credentialNameSchema.nullable().optional().transform((v) => (v === '' ? null : v)),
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
  const { credentialId } = parsedParams.data

  const credential = await db.query.identityCredentials.findFirst({
    where: and(
      eq(identityCredentials.id, credentialId),
      eq(identityCredentials.organizationId, organizationId),
    ),
    with: {
      nhiLinks: {
        with: {
          location: {
            with: {
              service: true,
            },
          },
        },
      },
      admins: {
        with: {
          user: true,
        },
      },
      ownerTeam: true,
      service: true,
      // preset は廃止方法ガイド（プリセットキータイプのみ持つ）の解決に使う
      keyType: {
        with: {
          preset: { columns: { revocationGuideUrl: true, revocationGuideText: true } },
        },
      },
      managedIntegration: { columns: { id: true, displayName: true } },
    },
  })

  if (!credential) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  const linkedLocations = credential.nhiLinks
    .filter((link) => link.location)
    .map((link) => ({
      id: link.location.id,
      identifier: link.location.identifier,
      serviceName: link.location.service.name,
      path: link.location.path,
      lastSeenAt: link.location.lastSeenAt,
      // 管理 Location（seiton への格納事実）とのリンクは接続中は解除できない（UI で無効化）
      isManaged: link.location.managedIntegrationId !== null,
      // リンクは Location のアーカイブ後も保持される（spec-inventory-lifecycle.md §5）ため、
      // 設置先として現役かどうかを UI で区別できるように返す
      archivedAt: link.location.archivedAt,
    }))

  const HISTORY_PREVIEW_LIMIT = 5
  // LIMIT+1 件取得し、超過分があれば「もっと見る」を表示する判定に使う
  // OR句を避けるため、2つのクエリに分けて結合する。
  // 発行元を同期しているインテグレーション（表示と §7 ガード判定に使う）も独立なので同時に引く
  // （managedIntegration とは別の関係のためリレーションではなく個別に引く）
  const [credentialLogs, linkLogs, sourceIntegration] = await Promise.all([
    db.query.auditLogs.findMany({
      where: and(
        eq(auditLogs.organizationId, organizationId),
        eq(auditLogs.resourceType, RESOURCE_TYPES.IDENTITY_CREDENTIAL),
        eq(auditLogs.resourceId, credentialId),
      ),
      orderBy: [desc(auditLogs.createdAt)],
      limit: HISTORY_PREVIEW_LIMIT + 1,
    }),
    db.query.auditLogs.findMany({
      where: and(
        eq(auditLogs.organizationId, organizationId),
        eq(auditLogs.resourceType, RESOURCE_TYPES.NHI_LINK),
        sql`(${auditLogs.before}->>'credentialId' = ${credentialId} OR ${auditLogs.after}->>'credentialId' = ${credentialId})`,
      ),
      orderBy: [desc(auditLogs.createdAt)],
      limit: HISTORY_PREVIEW_LIMIT + 1,
    }),
    credential.sourceIntegrationId
      ? db.query.integrations.findFirst({
          where: and(
            eq(integrations.id, credential.sourceIntegrationId),
            eq(integrations.organizationId, organizationId),
          ),
          columns: { id: true, displayName: true, status: true },
        })
      : Promise.resolve(null),
  ])
  const fetchedLogs = [...credentialLogs, ...linkLogs]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, HISTORY_PREVIEW_LIMIT + 1)

  const hasMore = fetchedLogs.length > HISTORY_PREVIEW_LIMIT
  const logs = hasMore ? fetchedLogs.slice(0, HISTORY_PREVIEW_LIMIT) : fetchedLogs

  return NextResponse.json({
    credential: {
      id: credential.id,
      service: { id: credential.service.id, name: credential.service.name, iconUrl: credential.service.iconUrl },
      keyType: { id: credential.keyType.id, name: credential.keyType.name },
      name: credential.name,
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
      // 発行元同期の状態（スキャナ専用列）。表示ステータスの導出に使う
      issuerStatus: credential.issuerStatus,
      issuerMissingSince: credential.issuerMissingSince,
      issuerSyncedAt: credential.issuerSyncedAt,
      plannedAction: credential.plannedAction,
      plannedActionNote: credential.plannedActionNote,
      sourceIntegrationId: credential.sourceIntegrationId,
      sourceIntegration: sourceIntegration
        ? { id: sourceIntegration.id, displayName: sourceIntegration.displayName, status: sourceIntegration.status }
        : null,
      // 廃止方法ガイド（プリセット由来のキータイプのみ。カスタムは null）
      revocationGuide:
        credential.keyType.preset &&
        (credential.keyType.preset.revocationGuideUrl || credential.keyType.preset.revocationGuideText)
          ? {
              url: credential.keyType.preset.revocationGuideUrl,
              text: credential.keyType.preset.revocationGuideText,
            }
          : null,
      enrichedAt: credential.enrichedAt,
      enrichmentSource: credential.enrichmentSource,
      createdAt: credential.createdAt,
      // 接続中のインテグレーションが自動管理している Credential か（バッジ表示・操作無効化用）
      managedIntegration: credential.managedIntegration
        ? { id: credential.managedIntegration.id, displayName: credential.managedIntegration.displayName }
        : null,
    },
    admins: credential.admins.map((admin) => ({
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
  const { credentialId } = parsedParams.data

  const body = await req.json()
  const parsed = patchSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const updated = await updateCredential({
      credentialId,
      organizationId,
      updates: parsed.data,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ credential: updated })
  } catch (err) {
    // NOT_FOUND → 404、管理 Credential の service / keyType 変更ロック → 409 を含む共通変換
    const errorResponse = credentialErrorResponse(err)
    if (errorResponse) return errorResponse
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
  const { credentialId } = parsedParams.data

  try {
    await archiveCredential({
      credentialId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    // NOT_FOUND → 404、システム管理 Credential のロック → 409 を含む共通変換
    const errorResponse = credentialErrorResponse(err)
    if (errorResponse) return errorResponse
    throw err
  }
})
