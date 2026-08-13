import { NextResponse, type NextRequest } from 'next/server'
import { and, eq, isNull, sql, lte, inArray, notInArray } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityLocations, identityCredentials, nhiLinks, locationAdmins, credentialAdmins, teamMembers, services, credentialKeyTypes, locationTypes, noteCredentials, notes } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

const querySchema = z.object({
  type: z.enum(['all', 'unlinked', 'rotation_due', 'note_unattached']).default('all'),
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

type NoteUnattachedTask = {
  taskType: 'note_unattached'
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: Date
}

type TaskItem = UnlinkedTask | RotationDueTask | NoteUnattachedTask

async function getUnlinkedTasks(organizationId: string, userId?: string): Promise<UnlinkedTask[]> {
  const query = db
    .select({
      locationId: identityLocations.id,
      identifier: identityLocations.identifier,
      serviceName: services.name,
      typeName: locationTypes.name,
      path: identityLocations.path,
      firstDetectedAt: identityLocations.firstDetectedAt,
    })
    .from(identityLocations)
    .innerJoin(services, eq(identityLocations.serviceId, services.id))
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

// myTask フィルタで管理者クエリとチームクエリを結合する際の credentialId 重複排除
function mergeByCredentialId<T extends { credentialId: string }>(rowGroups: T[][]): T[] {
  const seen = new Set<string>()
  const merged: T[] = []
  for (const row of rowGroups.flat()) {
    if (!seen.has(row.credentialId)) {
      seen.add(row.credentialId)
      merged.push(row)
    }
  }
  return merged
}

const rotationDueSelectFields = {
  credentialId: identityCredentials.id,
  serviceName: services.name,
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
    .innerJoin(services, eq(identityCredentials.serviceId, services.id))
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

  return mergeByCredentialId([byAdmin, byTeam]).map(toRotationDueTask)
}

const noteUnattachedSelectFields = {
  credentialId: identityCredentials.id,
  serviceName: services.name,
  keyTypeName: credentialKeyTypes.name,
  identifierHint: identityCredentials.identifierHint,
  createdAt: identityCredentials.createdAt,
}

function noteUnattachedBaseConditions(organizationId: string) {
  return [
    eq(identityCredentials.organizationId, organizationId),
    eq(identityCredentials.status, 'active'),
    // active なノートに 1 つも紐付いていない Credential を対象とする
    // （archived ノートのみに所属している場合も未紐付けとして扱う）
    notInArray(
      identityCredentials.id,
      db
        .select({ credentialId: noteCredentials.credentialId })
        .from(noteCredentials)
        .innerJoin(notes, and(
          eq(noteCredentials.noteId, notes.id),
          eq(notes.organizationId, organizationId),
          eq(notes.status, 'active'),
        )),
    ),
  ]
}

function toNoteUnattachedTask(row: {
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: Date
}): NoteUnattachedTask {
  return {
    taskType: 'note_unattached' as const,
    credentialId: row.credentialId,
    serviceName: row.serviceName,
    keyTypeName: row.keyTypeName,
    identifierHint: row.identifierHint,
    createdAt: row.createdAt,
  }
}

async function getNoteUnattachedTasks(organizationId: string, userId?: string): Promise<NoteUnattachedTask[]> {
  const baseQuery = () => db
    .select(noteUnattachedSelectFields)
    .from(identityCredentials)
    .innerJoin(services, eq(identityCredentials.serviceId, services.id))
    .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))

  if (!userId) {
    const rows = await baseQuery()
      .where(and(...noteUnattachedBaseConditions(organizationId)))
    return rows.map(toNoteUnattachedTask)
  }

  // OR を避けるため、管理者フィルタとチームフィルタを個別クエリで実行し結合
  const [byAdmin, byTeam] = await Promise.all([
    // 管理者フィルタ: credential_admins に自分がいる
    baseQuery()
      .where(and(
        ...noteUnattachedBaseConditions(organizationId),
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
        ...noteUnattachedBaseConditions(organizationId),
        inArray(
          identityCredentials.ownerTeamId,
          db.select({ teamId: teamMembers.teamId })
            .from(teamMembers)
            .where(eq(teamMembers.userId, userId)),
        ),
      )),
  ])

  return mergeByCredentialId([byAdmin, byTeam]).map(toNoteUnattachedTask)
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
  const [allUnlinked, allRotationDue, allNoteUnattached] = await Promise.all([
    getUnlinkedTasks(organizationId, filterUserId),
    getRotationDueTasks(organizationId, filterUserId),
    getNoteUnattachedTasks(organizationId, filterUserId),
  ])

  let tasks: TaskItem[]
  if (type === 'unlinked') {
    tasks = allUnlinked
  } else if (type === 'rotation_due') {
    tasks = allRotationDue
  } else if (type === 'note_unattached') {
    tasks = allNoteUnattached
  } else {
    tasks = [...allUnlinked, ...allRotationDue, ...allNoteUnattached]
  }

  return NextResponse.json({
    tasks,
    counts: {
      all: allUnlinked.length + allRotationDue.length + allNoteUnattached.length,
      unlinked: allUnlinked.length,
      rotation_due: allRotationDue.length,
      note_unattached: allNoteUnattached.length,
    },
  })
})
