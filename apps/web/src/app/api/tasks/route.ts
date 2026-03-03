import { NextResponse, type NextRequest } from 'next/server'
import { and, eq, isNull, sql, lte, inArray, or } from 'drizzle-orm'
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

async function getRotationDueTasks(organizationId: string, userId?: string): Promise<RotationDueTask[]> {
  const conditions = [
    eq(identitySubstances.organizationId, organizationId),
    eq(identitySubstances.status, 'active'),
    sql`${identitySubstances.rotationPeriodDays} IS NOT NULL`,
    lte(
      sql`COALESCE(${identitySubstances.lastRotatedAt}, ${identitySubstances.createdAt}) + (${identitySubstances.rotationPeriodDays} || ' days')::interval`,
      sql`NOW()`,
    ),
  ]

  if (userId) {
    const mySubstanceIds = db
      .select({ substanceId: substanceAdmins.substanceId })
      .from(substanceAdmins)
      .where(eq(substanceAdmins.userId, userId))

    const myTeamIds = db
      .select({ teamId: teamMembers.teamId })
      .from(teamMembers)
      .where(eq(teamMembers.userId, userId))

    conditions.push(
      or(
        inArray(identitySubstances.id, mySubstanceIds),
        inArray(identitySubstances.ownerTeamId, myTeamIds),
      )!,
    )
  }

  const rows = await db
    .select({
      substanceId: identitySubstances.id,
      serviceName: identitySubstances.serviceName,
      keyType: identitySubstances.keyType,
      lastRotatedAt: identitySubstances.lastRotatedAt,
      rotationPeriodDays: identitySubstances.rotationPeriodDays,
      createdAt: identitySubstances.createdAt,
    })
    .from(identitySubstances)
    .where(and(...conditions))

  return rows.map((row) => ({
    taskType: 'rotation_due' as const,
    substanceId: row.substanceId,
    serviceName: row.serviceName,
    keyType: row.keyType,
    lastRotatedAt: row.lastRotatedAt,
    rotationPeriodDays: row.rotationPeriodDays!,
    createdAt: row.createdAt,
  }))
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
