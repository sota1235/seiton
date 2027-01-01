import { NextResponse } from 'next/server'
import { and, eq, isNull, isNotNull, ilike, desc, asc, inArray, notInArray } from 'drizzle-orm'
import { union } from 'drizzle-orm/pg-core'
import { z } from 'zod'
import { db, identityLocations, nhiLinks, createManualLocation } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { fetchListPage, parseOptionalPageQuery } from '@/lib/pagination'
import { idSchema, createManualLocationBodySchema } from '@/lib/schemas'

const querySchema = z.object({
  serviceId: idSchema.optional(),
  typeId: idSchema.optional(),
  linkStatus: z.enum(['linked', 'unlinked']).optional(),
  // デフォルトは active のみ。'archived' でアーカイブのみ、'all' で両方
  status: z.enum(['active', 'archived', 'all']).optional(),
  search: z.string().max(200).optional(),
  sort: z.enum(['identifier', 'lastSeenAt', 'firstDetectedAt']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
})

export const GET = withAuth(async (req, _ctx, { organizationId }) => {
  const { searchParams } = new URL(req.url)
  const parsed = querySchema.safeParse(Object.fromEntries(searchParams))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }
  const pageQuery = parseOptionalPageQuery(req)
  if (pageQuery instanceof NextResponse) return pageQuery

  const { serviceId, typeId, linkStatus, status, search, sort, order } = parsed.data

  const conditions = [eq(identityLocations.organizationId, organizationId)]

  if (status === 'archived') {
    conditions.push(isNotNull(identityLocations.archivedAt))
  } else if (status !== 'all') {
    conditions.push(isNull(identityLocations.archivedAt))
  }

  if (serviceId) {
    conditions.push(eq(identityLocations.serviceId, serviceId))
  }

  if (typeId) {
    conditions.push(eq(identityLocations.typeId, typeId))
  }

  if (linkStatus) {
    const linkedIds = db
      .select({ id: nhiLinks.locationId })
      .from(nhiLinks)
      .innerJoin(identityLocations, eq(nhiLinks.locationId, identityLocations.id))
      .where(eq(identityLocations.organizationId, organizationId))
    conditions.push((linkStatus === 'linked' ? inArray : notInArray)(identityLocations.id, linkedIds))
  }

  if (search) {
    // LIKE のメタ文字（% _ \）をエスケープし、部分一致として扱う
    const pattern = `%${search.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
    const idsMatching = (column: typeof identityLocations.name | typeof identityLocations.identifier) =>
      db
        .select({ id: identityLocations.id })
        .from(identityLocations)
        .where(and(eq(identityLocations.organizationId, organizationId), ilike(column, pattern)))
    conditions.push(
      inArray(
        identityLocations.id,
        union(idsMatching(identityLocations.name), idsMatching(identityLocations.identifier)),
      ),
    )
  }

  // lastSeenAt はスキャンのたびに変わり、ページをめくる間に行が抜けたり重複したりするため、既定にしない
  const sortColumn = sort === 'identifier'
    ? identityLocations.identifier
    : sort === 'lastSeenAt'
      ? identityLocations.lastSeenAt
      : identityLocations.firstDetectedAt
  const orderFn = order === 'asc' ? asc : desc

  const where = and(...conditions)
  const { rows: locations, pageInfo } = await fetchListPage(
    pageQuery,
    (range) =>
      db.query.identityLocations.findMany({
        where,
        // 日時が同じ行もあるため、id も使ってページの境目を一定にする
        orderBy: [orderFn(sortColumn), orderFn(identityLocations.id)],
        ...range,
        with: {
          nhiLinks: {
            orderBy: (link, { asc }) => [asc(link.createdAt), asc(link.id)],
            with: {
              credential: {
                with: {
                  service: { columns: { name: true } },
                  keyType: { columns: { name: true } },
                },
              },
            },
          },
          integration: true,
          service: true,
          type: true,
          managedIntegration: { columns: { id: true, displayName: true } },
        },
      }),
    () => db.$count(identityLocations, where),
  )

  const items = locations.map((loc) => {
    const isLinked = loc.nhiLinks.length > 0
    // アーカイブしても紐付けは残るため、稼働中の Credential があればそちらを代表にする
    const credentials = loc.nhiLinks.map((link) => link.credential)
    const credential = credentials.find((c) => c.status !== 'archived') ?? credentials[0]

    return {
      id: loc.id,
      name: loc.name,
      identifier: loc.identifier,
      service: { id: loc.service.id, name: loc.service.name },
      type: { id: loc.type.id, name: loc.type.name },
      path: loc.path,
      integrationName: loc.integration?.displayName ?? null,
      managedIntegration: loc.managedIntegration
        ? { id: loc.managedIntegration.id, displayName: loc.managedIntegration.displayName }
        : null,
      isLinked,
      credentialName: credential
        ? credential.name ?? `${credential.service.name} / ${credential.keyType.name}`
        : null,
      credentialCount: loc.nhiLinks.length,
      archivedAt: loc.archivedAt,
      lastSeenAt: loc.lastSeenAt,
      firstDetectedAt: loc.firstDetectedAt,
    }
  })

  return NextResponse.json({ items, ...pageInfo })
})

export const POST = withAuth(
  {
    permission: ['inventory', 'create'],
    body: createManualLocationBodySchema,
    // 作成時の NOT_FOUND は body で指定した serviceId / typeId 等の誤りなので 400 で返す
    mapError: (err) => credentialErrorResponse(err, { notFoundStatus: 400 }),
  },
  async ({ organizationId, userId, actor, body }) => {
    const location = await createManualLocation({
      organizationId,
      name: body.name,
      identifier: body.identifier,
      serviceId: body.serviceId,
      typeId: body.typeId,
      note: body.note,
      adminUserIds: body.adminUserIds,
      createdByUserId: userId,
      actor,
    })

    return NextResponse.json({ location }, { status: 201 })
  },
)
