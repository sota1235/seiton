import { NextResponse } from 'next/server'
import { and, eq, ilike, desc, asc } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityCredentials, createCredential } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema, createCredentialBodySchema } from '@/lib/schemas'

const querySchema = z.object({
  status: z.enum(['active', 'archived', 'all']).optional(),
  sort: z.enum(['createdAt']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
  serviceId: idSchema.optional(),
  // 名前の部分一致（大文字小文字を区別しない）
  search: z.string().max(200).optional(),
})

export const GET = withAuth(async (req, _ctx, { organizationId }) => {
  const { searchParams } = new URL(req.url)
  const parsed = querySchema.safeParse(Object.fromEntries(searchParams))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { status, order, serviceId, search } = parsed.data

  const conditions = [eq(identityCredentials.organizationId, organizationId)]

  if (serviceId) {
    conditions.push(eq(identityCredentials.serviceId, serviceId))
  }

  if (search) {
    // LIKE のメタ文字（% _ \）をエスケープし、部分一致として扱う
    const pattern = `%${search.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
    conditions.push(ilike(identityCredentials.name, pattern))
  }

  // デフォルトは active のみ表示（status は active / archived の 2 値。spec-inventory-lifecycle.md）
  if (status === 'archived') {
    conditions.push(eq(identityCredentials.status, 'archived'))
  } else if (status !== 'all') {
    conditions.push(eq(identityCredentials.status, 'active'))
  }

  const sortColumn = identityCredentials.createdAt
  const orderFn = order === 'asc' ? asc : desc

  const credentials = await db.query.identityCredentials.findMany({
    where: and(...conditions),
    orderBy: [orderFn(sortColumn)],
    with: {
      // アーカイブ済み Location へのリンクは保持されるため、設置先の数は稼働中の Location だけを数える
      nhiLinks: { with: { location: { columns: { archivedAt: true } } } },
      ownerTeam: true,
      service: true,
      keyType: true,
      managedIntegration: { columns: { id: true, displayName: true } },
    },
  })

  const items = credentials.map((cred) => ({
    id: cred.id,
    service: { id: cred.service.id, name: cred.service.name, iconUrl: cred.service.iconUrl },
    keyType: { id: cred.keyType.id, name: cred.keyType.name },
    name: cred.name,
    purpose: cred.purpose,
    ownerTeamName: cred.ownerTeam?.name ?? null,
    ownerTeamId: cred.ownerTeamId,
    sensitivityLevel: cred.sensitivityLevel,
    lastRotatedAt: cred.lastRotatedAt,
    rotationPeriodDays: cred.rotationPeriodDays,
    status: cred.status,
    issuerStatus: cred.issuerStatus,
    issuerMissingSince: cred.issuerMissingSince,
    plannedAction: cred.plannedAction,
    sourceIntegrationId: cred.sourceIntegrationId,
    locationCount: cred.nhiLinks.filter((link) => !link.location?.archivedAt).length,
    createdAt: cred.createdAt,
    managedIntegration: cred.managedIntegration
      ? { id: cred.managedIntegration.id, displayName: cred.managedIntegration.displayName }
      : null,
  }))

  return NextResponse.json({ items })
})

export const POST = withAuth(async (req, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'create')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const body = await req.json()
  const parsed = createCredentialBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const credential = await createCredential({
      organizationId,
      ...parsed.data,
      createdByUserId: userId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ credential }, { status: 201 })
  } catch (err) {
    // 作成時の NOT_FOUND は body で指定された ownerTeamId 等の誤りなので 400 で返す
    const errorResponse = credentialErrorResponse(err, { notFoundStatus: 400 })
    if (errorResponse) return errorResponse
    throw err
  }
})
