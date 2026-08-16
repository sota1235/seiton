import { NextResponse } from 'next/server'
import { and, eq, desc, sql } from 'drizzle-orm'
import { z } from 'zod'
import {
  db,
  identityCredentials,
  auditLogs,
  updateCredential,
  revokeCredential,
  CredentialServiceError,
  RESOURCE_TYPES,
} from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { managedInventoryErrorResponse } from '@/lib/managed-inventory'
import {
  idSchema,
  serviceIdSchema,
  keyTypeIdSchema,
  purposeSchema,
  permissionsSchema,
  sensitivityLevelSchema,
  rotationPeriodDaysSchema,
  lastRotatedAtSchema,
} from '@/lib/schemas'

const paramsSchema = z.object({ credentialId: idSchema })

const patchSchema = z.object({
  serviceId: serviceIdSchema.optional(),
  keyTypeId: keyTypeIdSchema.optional(),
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
      keyType: true,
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
    }))

  const HISTORY_PREVIEW_LIMIT = 5
  // LIMIT+1 件取得し、超過分があれば「もっと見る」を表示する判定に使う
  // OR句を避けるため、2つのクエリに分けて結合する
  const [credentialLogs, linkLogs] = await Promise.all([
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
    if (err instanceof CredentialServiceError && err.code === 'NOT_FOUND') {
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
  const { credentialId } = parsedParams.data

  try {
    await revokeCredential({
      credentialId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    if (err instanceof CredentialServiceError && err.code === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Not Found' }, { status: 404 })
    }
    // インテグレーション接続中のシステム管理 Credential は削除・Revoke できない（409）
    const managed = managedInventoryErrorResponse(err)
    if (managed) return managed
    throw err
  }
})
