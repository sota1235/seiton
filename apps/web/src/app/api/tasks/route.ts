import { NextResponse, type NextRequest } from 'next/server'
import { and, eq, isNull, sql, lte } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityLocations, identitySubstances, nhiLinks } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

const querySchema = z.object({
  type: z.enum(['all', 'unlinked', 'rotation_due']).default('all'),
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

async function getUnlinkedTasks(organizationId: string): Promise<UnlinkedTask[]> {
  const rows = await db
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
    .where(
      and(
        eq(identityLocations.organizationId, organizationId),
        isNull(identityLocations.deletedAt),
        isNull(nhiLinks.id),
      ),
    )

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

async function getRotationDueTasks(organizationId: string): Promise<RotationDueTask[]> {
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
    .where(
      and(
        eq(identitySubstances.organizationId, organizationId),
        eq(identitySubstances.status, 'active'),
        sql`${identitySubstances.rotationPeriodDays} IS NOT NULL`,
        lte(
          sql`COALESCE(${identitySubstances.lastRotatedAt}, ${identitySubstances.createdAt}) + (${identitySubstances.rotationPeriodDays} || ' days')::interval`,
          sql`NOW()`,
        ),
      ),
    )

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

export const GET = withAuth(async (req: NextRequest, _ctx, { organizationId }) => {
  const url = new URL(req.url)
  const parsed = querySchema.safeParse({
    type: url.searchParams.get('type') ?? undefined,
  })
  if (!parsed.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { type } = parsed.data

  // 常に全タイプを取得（counts 用）
  const [allUnlinked, allRotationDue] = await Promise.all([
    getUnlinkedTasks(organizationId),
    getRotationDueTasks(organizationId),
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
