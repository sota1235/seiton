import { NextResponse, type NextRequest } from 'next/server'
import { and, eq, isNull, sql, lte, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityLocations, identitySubstances, nhiLinks, locationAdmins, substanceAdmins, teamMembers } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

const querySchema = z.object({
  type: z.enum(['all', 'unlinked', 'rotation_due']).default('all'),
  myTask: z.enum(['true', 'false']).optional(),
})

type UnlinkedTask = {
  taskType: 'unlinked'
  locationId: string
  identifier: string
  integrationType: string
  locationType: string
  path: string
  firstDetectedAt: Date
}

type RotationDueTask = {
  taskType: 'rotation_due'
  substanceId: string
  serviceName: string
  keyType: string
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
      integrationType: identityLocations.integrationType,
      locationType: identityLocations.locationType,
      path: identityLocations.path,
      firstDetectedAt: identityLocations.firstDetectedAt,
    })
    .from(identityLocations)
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
    integrationType: row.integrationType,
    locationType: row.locationType,
    path: row.path,
    firstDetectedAt: row.firstDetectedAt,
  }))
}

const rotationDueSelectFields = {
  substanceId: identitySubstances.id,
  serviceName: identitySubstances.serviceName,
  keyType: identitySubstances.keyType,
  lastRotatedAt: identitySubstances.lastRotatedAt,
  rotationPeriodDays: identitySubstances.rotationPeriodDays,
  createdAt: identitySubstances.createdAt,
}

function rotationDueBaseConditions(organizationId: string) {
  return [
    eq(identitySubstances.organizationId, organizationId),
    eq(identitySubstances.status, 'active'),
    sql`${identitySubstances.rotationPeriodDays} IS NOT NULL`,
    lte(
      sql`COALESCE(${identitySubstances.lastRotatedAt}, ${identitySubstances.createdAt}) + (${identitySubstances.rotationPeriodDays} || ' days')::interval`,
      sql`NOW()`,
    ),
  ]
}

function toRotationDueTask(row: {
  substanceId: string
  serviceName: string
  keyType: string
  lastRotatedAt: Date | null
  rotationPeriodDays: number | null
  createdAt: Date
}): RotationDueTask {
  return {
    taskType: 'rotation_due' as const,
    substanceId: row.substanceId,
    serviceName: row.serviceName,
    keyType: row.keyType,
    lastRotatedAt: row.lastRotatedAt,
    rotationPeriodDays: row.rotationPeriodDays!,
    createdAt: row.createdAt,
  }
}

async function getRotationDueTasks(organizationId: string, userId?: string): Promise<RotationDueTask[]> {
  if (!userId) {
    const rows = await db
      .select(rotationDueSelectFields)
      .from(identitySubstances)
      .where(and(...rotationDueBaseConditions(organizationId)))
    return rows.map(toRotationDueTask)
  }

  // OR を避けるため、管理者フィルタとチームフィルタを個別クエリで実行し結合
  const [byAdmin, byTeam] = await Promise.all([
    // 管理者フィルタ: substance_admins に自分がいる
    db
      .select(rotationDueSelectFields)
      .from(identitySubstances)
      .where(and(
        ...rotationDueBaseConditions(organizationId),
        inArray(
          identitySubstances.id,
          db.select({ substanceId: substanceAdmins.substanceId })
            .from(substanceAdmins)
            .where(eq(substanceAdmins.userId, userId)),
        ),
      )),
    // チームフィルタ: 自分のチームがオーナーチーム
    db
      .select(rotationDueSelectFields)
      .from(identitySubstances)
      .where(and(
        ...rotationDueBaseConditions(organizationId),
        inArray(
          identitySubstances.ownerTeamId,
          db.select({ teamId: teamMembers.teamId })
            .from(teamMembers)
            .where(eq(teamMembers.userId, userId)),
        ),
      )),
  ])

  // substanceId で重複排除して結合
  const seen = new Set<string>()
  const merged: RotationDueTask[] = []
  for (const row of [...byAdmin, ...byTeam]) {
    if (!seen.has(row.substanceId)) {
      seen.add(row.substanceId)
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
