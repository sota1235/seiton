import { NextResponse } from 'next/server'
import { and, eq, ilike, desc, asc, isNotNull, isNull, ne, notInArray } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityCredentials, createCredential } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { fetchListPage, parseOptionalPageQuery } from '@/lib/pagination'
import { idSchema, identifierHintSchema, createCredentialBodySchema } from '@/lib/schemas'

const querySchema = z.object({
  status: z.enum(['active', 'archived', 'all']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
  serviceId: idSchema.optional(),
  keyTypeId: idSchema.optional(),
  // 名前の部分一致（大文字小文字を区別しない）
  search: z.string().max(200).optional(),
  identifierHint: identifierHintSchema.optional(),
  // このキーの入れ替え先にできるものだけを返す。サービスとキータイプは別に指定する
  successorFor: idSchema.optional(),
})

export const GET = withAuth(async (req, _ctx, { organizationId }) => {
  const { searchParams } = new URL(req.url)
  const parsed = querySchema.safeParse(Object.fromEntries(searchParams))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }
  const pageQuery = parseOptionalPageQuery(req)
  if (pageQuery instanceof NextResponse) return pageQuery

  const { status, order, serviceId, keyTypeId, search, identifierHint, successorFor } = parsed.data

  const conditions = [eq(identityCredentials.organizationId, organizationId)]

  if (serviceId) {
    conditions.push(eq(identityCredentials.serviceId, serviceId))
  }

  if (keyTypeId) {
    conditions.push(eq(identityCredentials.keyTypeId, keyTypeId))
  }

  if (identifierHint) {
    conditions.push(eq(identityCredentials.identifierHint, identifierHint))
  }

  if (search) {
    // LIKE のメタ文字（% _ \）をエスケープし、部分一致として扱う
    const pattern = `%${search.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
    conditions.push(ilike(identityCredentials.name, pattern))
  }

  if (successorFor) {
    conditions.push(
      ne(identityCredentials.id, successorFor),
      isNull(identityCredentials.managedIntegrationId),
      isNull(identityCredentials.replacesCredentialId),
      notInArray(
        identityCredentials.id,
        db
          .select({ id: identityCredentials.replacesCredentialId })
          .from(identityCredentials)
          .where(
            and(
              eq(identityCredentials.organizationId, organizationId),
              isNotNull(identityCredentials.replacesCredentialId),
            ),
          ),
      ),
    )
  }

  // デフォルトは active のみ表示（status は active / archived の 2 値。spec-inventory-lifecycle.md）
  if (status === 'archived') {
    conditions.push(eq(identityCredentials.status, 'archived'))
  } else if (status !== 'all') {
    conditions.push(eq(identityCredentials.status, 'active'))
  }

  const sortColumn = identityCredentials.createdAt
  const orderFn = order === 'asc' ? asc : desc

  const where = and(...conditions)
  const { rows, pageInfo } = await fetchListPage(
    pageQuery,
    (range) =>
      db.query.identityCredentials.findMany({
        where,
        // スキャンで登録した行は作成日時が並ぶため、id も使ってページの境目を一定にする
        orderBy: [orderFn(sortColumn), orderFn(identityCredentials.id)],
        ...range,
        with: {
          // アーカイブ済み Location へのリンクは保持されるため、設置先の数は稼働中の Location だけを数える
          nhiLinks: { with: { location: { columns: { archivedAt: true } } } },
          ownerTeam: true,
          service: true,
          keyType: true,
          managedIntegration: { columns: { id: true, displayName: true } },
        },
      }),
    () => db.$count(identityCredentials, where),
  )

  const items = rows.map((cred) => ({
    id: cred.id,
    service: { id: cred.service.id, name: cred.service.name, iconUrl: cred.service.iconUrl },
    keyType: { id: cred.keyType.id, name: cred.keyType.name },
    name: cred.name,
    identifierHint: cred.identifierHint,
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

  return NextResponse.json({ items, ...pageInfo })
})

export const POST = withAuth(
  {
    permission: ['inventory', 'create'],
    body: createCredentialBodySchema,
    // 作成時の NOT_FOUND は body で指定された ownerTeamId 等の誤りなので 400 で返す
    mapError: (err) => credentialErrorResponse(err, { notFoundStatus: 400 }),
  },
  async ({ organizationId, userId, actor, body }) => {
    const credential = await createCredential({
      organizationId,
      ...body,
      createdByUserId: userId,
      actor,
    })

    return NextResponse.json({ credential }, { status: 201 })
  },
)
