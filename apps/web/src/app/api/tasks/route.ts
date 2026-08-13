import { NextResponse, type NextRequest } from 'next/server'
import { and, eq, isNull, sql, lte, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityLocations, identityCredentials, nhiLinks, locationAdmins, credentialAdmins, teamMembers, credentialServices, credentialKeyTypes, locationServices, locationTypes } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

const querySchema = z.object({
  type: z.enum(['all', 'unlinked', 'rotation_due']).default('all'),
  myTask: z.enum(['true', 'false']).optional(),
})

type UnlinkedTask = {
  taskType: 'unlinked'
  locationId: string
  identifier: string
  serviceName: string
  typeName: string
  path: string
  firstDetectedAt: Date
}

type RotationDueTask = {
  taskType: 'rotation_due'
  credentialId: string
  serviceName: string
  keyTypeName: string
  lastRotatedAt: Date | null
  rotationPeriodDays: number
  createdAt: Date
}

type TaskItem = UnlinkedTask | RotationDueTask

async function getUnlinkedTasks(organizationId: string, userId?: string): Promise<UnlinkedTask[]> {
  const query = db
    .select({
      locationId: identityLocations.id,
      identifier: identityLocations.identifier,
      serviceName: locationServices.name,
      typeName: locationTypes.name,
      path: identityLocations.path,
      firstDetectedAt: identityLocations.firstDetectedAt,
    })
    .from(identityLocations)
    .innerJoin(locationServices, eq(identityLocations.serviceId, locationServices.id))
    .innerJoin(locationTypes, eq(identityLocations.typeId, locationTypes.id))
    .leftJoin(nhiLinks, eq(identityLocations.id, nhiLinks.locationId))

  const conditions = [
    eq(identityLocations.organizationId, organizationId),
    isNull(identityLocations.deletedAt),
    isNull(nhiLinks.id),
  ]

  if (userId) {
    const myLocationIds = db
      .select({ locationId: locationAdmins.locationId })
      .from(locationAdmins)
      .where(eq(locationAdmins.userId, userId))
    conditions.push(inArray(identityLocations.id, myLocationIds))
  }

  const rows = await query.where(and(...conditions))

  return rows.map((row) => ({
    taskType: 'unlinked' as const,
    locationId: row.locationId,
    identifier: row.identifier,
    serviceName: row.serviceName,
    typeName: row.typeName,
    path: row.path,
    firstDetectedAt: row.firstDetectedAt,
  }))
}

const rotationDueSelectFields = {
  credentialId: identityCredentials.id,
  serviceName: credentialServices.name,
  keyTypeName: credentialKeyTypes.name,
  lastRotatedAt: identityCredentials.lastRotatedAt,
  rotationPeriodDays: identityCredentials.rotationPeriodDays,
  createdAt: identityCredentials.createdAt,
}

function rotationDueBaseConditions(organizationId: string) {
  return [
    eq(identityCredentials.organizationId, organizationId),
    eq(identityCredentials.status, 'active'),
    sql`${identityCredentials.rotationPeriodDays} IS NOT NULL`,
    lte(
      sql`COALESCE(${identityCredentials.lastRotatedAt}, ${identityCredentials.createdAt}) + (${identityCredentials.rotationPeriodDays} || ' days')::interval`,
      sql`NOW()`,
    ),
  ]
}

function toRotationDueTask(row: {
  credentialId: string
  serviceName: string
  keyTypeName: string
  lastRotatedAt: Date | null
  rotationPeriodDays: number | null
  createdAt: Date
}): RotationDueTask {
  return {
    taskType: 'rotation_due' as const,
    credentialId: row.credentialId,
    serviceName: row.serviceName,
    keyTypeName: row.keyTypeName,
    lastRotatedAt: row.lastRotatedAt,
    rotationPeriodDays: row.rotationPeriodDays!,
    createdAt: row.createdAt,
  }
}

async function getRotationDueTasks(organizationId: string, userId?: string): Promise<RotationDueTask[]> {
  const baseQuery = () => db
    .select(rotationDueSelectFields)
    .from(identityCredentials)
    .innerJoin(credentialServices, eq(identityCredentials.serviceId, credentialServices.id))
    .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))

  if (!userId) {
    const rows = await baseQuery()
      .where(and(...rotationDueBaseConditions(organizationId)))
    return rows.map(toRotationDueTask)
  }

  // OR を避けるため、管理者フィルタとチームフィルタを個別クエリで実行し結合
  const [byAdmin, byTeam] = await Promise.all([
    // 管理者フィルタ: credential_admins に自分がいる
    baseQuery()
      .where(and(
        ...rotationDueBaseConditions(organizationId),
        inArray(
          identityCredentials.id,
          db.select({ credentialId: credentialAdmins.credentialId })
            .from(credentialAdmins)
            .where(eq(credentialAdmins.userId, userId)),
        ),
      )),
    // チームフィルタ: 自分のチームがオーナーチーム
    baseQuery()
      .where(and(
        ...rotationDueBaseConditions(organizationId),
        inArray(
          identityCredentials.ownerTeamId,
          db.select({ teamId: teamMembers.teamId })
            .from(teamMembers)
            .where(eq(teamMembers.userId, userId)),
        ),
      )),
  ])

  // credentialId で重複排除して結合
  const seen = new Set<string>()
  const merged: RotationDueTask[] = []
  for (const row of [...byAdmin, ...byTeam]) {
    if (!seen.has(row.credentialId)) {
      seen.add(row.credentialId)
      merged.push(toRotationDueTask(row))
    }
  }
  return merged
}

export const GET = withAuth(async (req: NextRequest, _ctx, { organizationId, userId }) => {
  const url = new URL(req.url)
  const parsed = querySchema.safeParse({
    type: url.searchParams.get('type') ?? undefined,
    myTask: url.searchParams.get('myTask') ?? undefined,
  })
  if (!parsed.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { type, myTask } = parsed.data
  const filterUserId = myTask === 'true' ? userId : undefined

  // 常に全タイプを取得（counts 用）
  const [allUnlinked, allRotationDue] = await Promise.all([
    getUnlinkedTasks(organizationId, filterUserId),
    getRotationDueTasks(organizationId, filterUserId),
  ])

  let tasks: TaskItem[]
  if (type === 'unlinked') {
    tasks = allUnlinked
  } else if (type === 'rotation_due') {
    tasks = allRotationDue
  } else {
    tasks = [...allUnlinked, ...allRotationDue]
  }

  return NextResponse.json({
    tasks,
    counts: {
      all: allUnlinked.length + allRotationDue.length,
      unlinked: allUnlinked.length,
      rotation_due: allRotationDue.length,
    },
  })
})
