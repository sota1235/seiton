import { and, eq, isNull, sql, lte, inArray, notInArray } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { db, identityLocations, identityCredentials, nhiLinks, locationAdmins, credentialAdmins, teamMembers, services, credentialKeyTypes, locationTypes, noteCredentials, notes } from '@seiton/db'

export type UnlinkedTask = {
  taskType: 'unlinked'
  locationId: string
  identifier: string
  serviceName: string
  typeName: string
  path: string
  firstDetectedAt: Date
}

export type RotationDueTask = {
  taskType: 'rotation_due'
  credentialId: string
  serviceName: string
  keyTypeName: string
  lastRotatedAt: Date | null
  rotationPeriodDays: number
  createdAt: Date
}

export type NoteUnattachedTask = {
  taskType: 'note_unattached'
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: Date
}

export type TaskItem = UnlinkedTask | RotationDueTask | NoteUnattachedTask

function unlinkedConditions(organizationId: string, userId?: string): SQL[] {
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

  return conditions
}

export async function getUnlinkedTasks(organizationId: string, userId?: string): Promise<UnlinkedTask[]> {
  const rows = await db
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
    .where(and(...unlinkedConditions(organizationId, userId)))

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

export async function countUnlinkedTasks(organizationId: string, userId?: string): Promise<number> {
  // services / locationTypes は表示列のためだけの JOIN（FK は NOT NULL）なので件数取得では省く
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(identityLocations)
    .leftJoin(nhiLinks, eq(identityLocations.id, nhiLinks.locationId))
    .where(and(...unlinkedConditions(organizationId, userId)))
  return rows[0]?.count ?? 0
}

// myTask フィルタで管理者クエリとチームクエリを結合する際の credentialId 重複排除
export function mergeByCredentialId<T extends { credentialId: string }>(rowGroups: T[][]): T[] {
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

/**
 * Credential 系タスクの共通クエリ実行。
 * userId 指定時（myTask フィルタ）は OR を避けるため（.claude/rules/sql-no-or-clause.md）、
 * 管理者フィルタとチームフィルタを個別クエリで実行し credentialId で重複排除して結合する。
 * 「自分のタスク」の所有権ルールはこの関数だけが持つ。
 */
export async function queryCredentialTaskRows<Row extends { credentialId: string }>(
  buildQuery: (conditions: SQL[]) => PromiseLike<Row[]>,
  baseConditions: SQL[],
  userId?: string,
): Promise<Row[]> {
  if (!userId) {
    return await buildQuery(baseConditions)
  }

  const [byAdmin, byTeam] = await Promise.all([
    // 管理者フィルタ: credential_admins に自分がいる
    buildQuery([
      ...baseConditions,
      inArray(
        identityCredentials.id,
        db.select({ credentialId: credentialAdmins.credentialId })
          .from(credentialAdmins)
          .where(eq(credentialAdmins.userId, userId)),
      ),
    ]),
    // チームフィルタ: 自分のチームがオーナーチーム
    buildQuery([
      ...baseConditions,
      inArray(
        identityCredentials.ownerTeamId,
        db.select({ teamId: teamMembers.teamId })
          .from(teamMembers)
          .where(eq(teamMembers.userId, userId)),
      ),
    ]),
  ])

  return mergeByCredentialId([byAdmin, byTeam])
}

// Credential 系タスクの件数取得。base 条件は identityCredentials の列しか参照しないため
// 表示列用の services / credentialKeyTypes JOIN（FK は NOT NULL）を省く
async function countCredentialTasks(baseConditions: SQL[], userId?: string): Promise<number> {
  if (!userId) {
    const rows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(identityCredentials)
      .where(and(...baseConditions))
    return rows[0]?.count ?? 0
  }

  // myTask は 2 クエリ間の重複排除が必要なため id のみ取得して JS で数える
  const rows = await queryCredentialTaskRows(
    (conditions) => db
      .select({ credentialId: identityCredentials.id })
      .from(identityCredentials)
      .where(and(...conditions)),
    baseConditions,
    userId,
  )
  return rows.length
}

export function countRotationDueTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(rotationDueBaseConditions(organizationId), userId)
}

export function countNoteUnattachedTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(noteUnattachedBaseConditions(organizationId), userId)
}

const rotationDueSelectFields = {
  credentialId: identityCredentials.id,
  serviceName: services.name,
  keyTypeName: credentialKeyTypes.name,
  lastRotatedAt: identityCredentials.lastRotatedAt,
  rotationPeriodDays: identityCredentials.rotationPeriodDays,
  createdAt: identityCredentials.createdAt,
}

function rotationDueBaseConditions(organizationId: string): SQL[] {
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

export function toRotationDueTask(row: {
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

export async function getRotationDueTasks(organizationId: string, userId?: string): Promise<RotationDueTask[]> {
  const rows = await queryCredentialTaskRows(
    (conditions) => db
      .select(rotationDueSelectFields)
      .from(identityCredentials)
      .innerJoin(services, eq(identityCredentials.serviceId, services.id))
      .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))
      .where(and(...conditions)),
    rotationDueBaseConditions(organizationId),
    userId,
  )
  return rows.map(toRotationDueTask)
}

const noteUnattachedSelectFields = {
  credentialId: identityCredentials.id,
  serviceName: services.name,
  keyTypeName: credentialKeyTypes.name,
  identifierHint: identityCredentials.identifierHint,
  createdAt: identityCredentials.createdAt,
}

function noteUnattachedBaseConditions(organizationId: string): SQL[] {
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

export function toNoteUnattachedTask(row: {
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

export async function getNoteUnattachedTasks(organizationId: string, userId?: string): Promise<NoteUnattachedTask[]> {
  const rows = await queryCredentialTaskRows(
    (conditions) => db
      .select(noteUnattachedSelectFields)
      .from(identityCredentials)
      .innerJoin(services, eq(identityCredentials.serviceId, services.id))
      .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))
      .where(and(...conditions)),
    noteUnattachedBaseConditions(organizationId),
    userId,
  )
  return rows.map(toNoteUnattachedTask)
}
